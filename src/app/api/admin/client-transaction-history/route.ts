import { isStaffRole } from "@/lib/auth/staffRoles";
import { requireStaffPermission } from "@/lib/auth/authorization";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { verifyJwtToken } from "@/lib/jwt";
import { prisma } from "@/lib/prisma";
import { BILLED_CUSTOMER_ROLES } from "@/lib/customerRoles";
import {
  createLuxorClient,
  LuxorClient,
  SubaccountsResponse,
  Transaction,
} from "@/lib/luxor";
import { createBraiinsClient } from "@/lib/braiins";
import { franchiseeUserFilter } from "@/lib/franchiseeScope";
import { cached } from "@/lib/ttlCache";

/**
 * Transaction object with customer information
 */
interface ClientTransaction {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  pool: "Luxor" | "Braiins";
  date_time: string;
  transaction_type: "credit" | "debit";
  currency_amount: number;
  usd_equivalent: number;
  transaction_category: string;
  transaction_id: string;
  subaccount_name: string;
}

interface Customer {
  id: string;
  email: string;
  name: string | null;
  companyName: string | null;
}

/** One customer's login on a pool. */
interface Auth {
  userId: string;
  authKey: string;
}

interface Filters {
  type: string;
  startDate: string;
  endDate: string;
}

/** Requests in flight at once when a pool needs one call per account. */
const POOL_CONCURRENCY = 5;
/** The largest page Luxor returns for transactions. */
const LUXOR_PAGE_SIZE = 5000;
/** How long paging and sorting reuse one load of the pools' data. */
const CACHE_TTL_MS = 2 * 60 * 1000;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

type SortKey = (a: ClientTransaction) => string | number;
const SORT_KEYS: Record<string, SortKey> = {
  customerName: (t) => t.customerName,
  dateTime: (t) => Date.parse(t.date_time),
  pool: (t) => t.pool,
  type: (t) => t.transaction_type ?? "",
  amount: (t) => t.currency_amount,
  amountUsd: (t) => t.usd_equivalent,
};

const compare = (a: string | number, b: string | number) =>
  typeof a === "number" ? a - (b as number) : a.localeCompare(b as string);

/** A sorted copy. Equal rows are newest first, so pages don't overlap. */
function sortTransactions(
  transactions: ClientTransaction[],
  sort: string,
  order: string,
) {
  const key = SORT_KEYS[sort];
  const direction = order === "asc" ? 1 : -1;
  return [...transactions].sort(
    (a, b) =>
      direction * compare(key(a), key(b)) ||
      Date.parse(b.date_time) - Date.parse(a.date_time) ||
      a.id.localeCompare(b.id),
  );
}

/** The pool API's own message (e.g. Luxor's "[permission_denied] ..."). */
function poolErrorMessage(error: unknown): string {
  const data = (error as { response?: { data?: { message?: unknown } } })
    ?.response?.data;
  if (typeof data?.message === "string") return data.message;
  return error instanceof Error ? error.message : String(error);
}

/** `fn` over `items`, a few at a time, keeping their order. */
async function mapLimit<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(POOL_CONCURRENCY, items.length) }, worker),
  );
  return results;
}

/** Every subaccount name Luxor lists, or null if the list couldn't be read. */
async function listLuxorSubaccounts(): Promise<Set<string> | null> {
  try {
    const client = createLuxorClient("transaction-history");
    const names = new Set<string>();
    let page = 1;
    let hasMore = true;
    while (hasMore) {
      const data = await client.request<SubaccountsResponse>(
        "/pool/subaccounts",
        { page_number: page++, page_size: 100 },
      );
      data.subaccounts.forEach((s) => names.add(s.name));
      hasMore = !!data.pagination?.next_page_url;
    }
    return names;
  } catch (error) {
    console.error(
      "[Client Transaction History API] Could not list Luxor subaccounts:",
      error,
    );
    return null;
  }
}

/**
 * All pages, so no transaction is lost. The first says how many rows there
 * are; the rest are then fetched together.
 */
async function fetchLuxorPages(
  client: LuxorClient,
  subaccountNames: string[],
  filters: Filters,
): Promise<Transaction[]> {
  const page = (pageNumber: number) =>
    client.getTransactions("BTC", {
      subaccount_names: subaccountNames.join(","),
      start_date: filters.startDate,
      end_date: filters.endDate,
      page_number: pageNumber,
      page_size: LUXOR_PAGE_SIZE,
      ...(filters.type !== "all" ? { transaction_type: filters.type } : {}),
    });

  const first = await page(1);
  const { item_count, page_size } = first.pagination ?? {};
  const pageCount = Math.ceil(item_count / page_size) || 1;
  const rest = await mapLimit(
    Array.from({ length: pageCount - 1 }, (_, i) => i + 2),
    page,
  );

  const pages = [first, ...rest];
  // In case rows arrived since the first page was counted
  let last = pages[pages.length - 1];
  for (let n = pageCount + 1; last.pagination?.next_page_url; n++) {
    pages.push((last = await page(n)));
  }
  return pages.flatMap((p) => p.transactions);
}

/**
 * One call for every subaccount Luxor lists. Luxor rejects a whole call (403)
 * if any name in it isn't in our account, so names it doesn't list are asked
 * for one by one, which also yields the reason to show. A batch that still
 * fails is retried one name at a time.
 */
async function fetchLuxorTransactions(
  auths: Auth[],
  listedPromise: Promise<Set<string> | null>,
  filters: Filters,
  emailOf: (userId: string) => string | undefined,
) {
  const transactions: Transaction[] = [];
  const warnings: string[] = [];
  if (auths.length === 0) return { transactions, warnings };

  try {
    const listed = await listedPromise;
    const client = createLuxorClient("transaction-history");
    const batch = auths.filter((a) => !listed || listed.has(a.authKey));
    const alone = auths.filter((a) => listed && !listed.has(a.authKey));

    const fetchAlone = (list: Auth[]) =>
      mapLimit(list, async ({ authKey, userId }) => {
        try {
          return {
            rows: await fetchLuxorPages(client, [authKey], filters),
          };
        } catch (error) {
          console.error(
            `[Client Transaction History API] Luxor fetch failed for subaccount ${authKey}:`,
            error,
          );
          return {
            rows: [],
            warning: `Luxor subaccount "${authKey}" (${emailOf(userId) ?? "unknown customer"}) could not be loaded: ${poolErrorMessage(error)}`,
          };
        }
      });

    const fetchBatch = async () => {
      if (batch.length === 0) return [];
      try {
        return [
          {
            rows: await fetchLuxorPages(
              client,
              batch.map((a) => a.authKey),
              filters,
            ),
          },
        ];
      } catch (error) {
        console.error(
          "[Client Transaction History API] Batched Luxor fetch failed, retrying per subaccount:",
          error,
        );
        return fetchAlone(batch);
      }
    };

    const results = await Promise.all([fetchBatch(), fetchAlone(alone)]);
    for (const result of results.flat()) {
      for (const row of result.rows) transactions.push(row);
      if ("warning" in result && result.warning) warnings.push(result.warning);
    }
  } catch (error) {
    console.error(
      "[Client Transaction History API] Error fetching Luxor transactions:",
      error,
    );
    warnings.push(
      `Luxor transactions could not be loaded: ${poolErrorMessage(error)}`,
    );
  }
  return { transactions, warnings };
}

/** Braiins has one token per customer, so one payouts call each. */
async function fetchBraiinsPayouts(
  auths: Auth[],
  filters: Filters,
  emailOf: (userId: string) => string | undefined,
) {
  const results = await mapLimit(auths, async (auth) => {
    try {
      const response = await createBraiinsClient(auth.authKey).getPayouts({
        from: filters.startDate,
        to: filters.endDate,
      });
      const payouts = [
        ...(response?.onchain || []),
        ...(response?.lightning || []),
      ];
      return { auth, payouts };
    } catch (error) {
      console.error(
        `[Client Transaction History API] Error fetching Braiins payouts for customer ${auth.userId}:`,
        error,
      );
      return {
        auth,
        payouts: [],
        warning: `Braiins payouts for ${emailOf(auth.userId) ?? auth.userId} could not be loaded: ${poolErrorMessage(error)}`,
      };
    }
  });
  return {
    results,
    warnings: results.flatMap((r) => (r.warning ? [r.warning] : [])),
  };
}

/** Every transaction the filters match, with totals over all of them. */
async function loadHistory(
  currentUser: { id: string; role: string },
  customerIds: string[] | null,
  poolFilter: string,
  filters: Filters,
) {
  const customerWhere: Prisma.UserWhereInput = {
    role: { in: BILLED_CUSTOMER_ROLES },
    ...franchiseeUserFilter(currentUser),
  };
  if (customerIds) customerWhere.id = { in: customerIds };

  // Neither query nor Luxor's list depends on another: start all three.
  const listedPromise =
    poolFilter === "braiins" ? Promise.resolve(null) : listLuxorSubaccounts();
  const [customers, poolAuths] = await Promise.all([
    prisma.user.findMany({
      where: customerWhere,
      select: { id: true, email: true, name: true, companyName: true },
    }),
    prisma.poolAuth.findMany({
      where: { user: customerWhere },
      select: {
        userId: true,
        authKey: true,
        pool: { select: { name: true } },
      },
    }),
  ]);

  // Group pool auths by pool type
  const luxorAuths = poolAuths.filter(
    (pa) => pa.pool.name.toLowerCase() === "luxor",
  );
  const braiinsAuths = poolAuths.filter(
    (pa) => pa.pool.name.toLowerCase() === "braiins",
  );

  // Create mapping of customer ID for quick lookup
  const customerMap = new Map<string, Customer>();
  customers.forEach((c) => customerMap.set(c.id, c));

  const subaccountToCustomer = new Map(
    luxorAuths.map((a) => [a.authKey, a.userId]),
  );
  const emailOf = (userId: string) => customerMap.get(userId)?.email;
  const [luxor, braiins] = await Promise.all([
    fetchLuxorTransactions(
      poolFilter === "braiins" ? [] : luxorAuths,
      listedPromise,
      filters,
      emailOf,
    ),
    fetchBraiinsPayouts(
      poolFilter === "luxor" ? [] : braiinsAuths,
      filters,
      emailOf,
    ),
  ]);

  const allTransactions: ClientTransaction[] = [];
  // Pool fetches that failed, shown above the table so a missing pool
  // isn't mistaken for "no transactions".
  const warnings = [...luxor.warnings, ...braiins.warnings];

  const summaryStats = {
    totalCredits: 0,
    totalDebits: 0,
    netAmount: 0,
    totalCreditsUsd: 0,
    totalDebitsUsd: 0,
    netAmountUsd: 0,
  };

  const poolStats = {
    luxor: {
      count: 0,
      totalCredits: 0,
      totalDebits: 0,
      netAmount: 0,
      totalCreditsUsd: 0,
      totalDebitsUsd: 0,
      netAmountUsd: 0,
    },
    braiins: {
      count: 0,
      totalCredits: 0,
      totalDebits: 0,
      netAmount: 0,
      totalCreditsUsd: 0,
      totalDebitsUsd: 0,
      netAmountUsd: 0,
    },
  };

  for (const tx of luxor.transactions) {
    const customerId = subaccountToCustomer.get(tx.subaccount_name);
    const customer = customerId ? customerMap.get(customerId) : undefined;
    if (!customer) {
      console.warn(
        `[Client Transaction History API] Transaction for unknown subaccount: ${tx.subaccount_name}`,
      );
      continue;
    }

    allTransactions.push({
      id: `${customer.id}-${tx.transaction_id}`,
      customerId: customer.id,
      customerName: customer.name || customer.email,
      customerEmail: customer.email,
      pool: "Luxor",
      date_time: tx.date_time,
      transaction_type: tx.transaction_type as "credit" | "debit",
      currency_amount: parseFloat(tx.currency_amount.toFixed(8)),
      usd_equivalent: parseFloat(tx.usd_equivalent.toFixed(2)),
      transaction_category: tx.transaction_category,
      transaction_id: tx.transaction_id,
      subaccount_name: tx.subaccount_name,
    });

    // Totals use the unrounded amounts
    poolStats.luxor.count++;
    const type = tx.transaction_type?.toLowerCase().trim();
    if (type === "credit") {
      for (const stats of [summaryStats, poolStats.luxor]) {
        stats.totalCredits += tx.currency_amount;
        stats.totalCreditsUsd += tx.usd_equivalent;
      }
    } else if (type === "debit") {
      for (const stats of [summaryStats, poolStats.luxor]) {
        stats.totalDebits += tx.currency_amount;
        stats.totalDebitsUsd += tx.usd_equivalent;
      }
    } else {
      // Listed in the table, left out of the totals
      console.warn(
        `[Client Transaction History API] Unhandled transaction_type "${tx.transaction_type}" for transaction ${tx.transaction_id}`,
      );
    }
  }

  // A payout leaves the pool balance, so it's a debit - the same as
  // Luxor's "Payment" rows.
  for (const { auth, payouts } of braiins.results) {
    const customer = customerMap.get(auth.userId);
    if (!customer || filters.type === "credit") continue;

    for (const payout of payouts) {
      const btcAmount = payout.amount_sats / 100_000_000;
      allTransactions.push({
        id: `${customer.id}-${payout.tx_id || "pending"}`,
        customerId: customer.id,
        customerName: customer.name || customer.email,
        customerEmail: customer.email,
        pool: "Braiins",
        date_time: new Date(payout.resolved_at_ts * 1000).toISOString(),
        transaction_type: "debit",
        currency_amount: btcAmount,
        usd_equivalent: 0, // Braiins API doesn't provide USD equivalent
        transaction_category: "Payment",
        transaction_id: payout.tx_id || "pending",
        subaccount_name: auth.authKey,
      });
      summaryStats.totalDebits += btcAmount;
      poolStats.braiins.count++;
      poolStats.braiins.totalDebits += btcAmount;
    }
  }

  // Calculate net amounts
  summaryStats.netAmount = summaryStats.totalCredits - summaryStats.totalDebits;
  summaryStats.netAmountUsd =
    summaryStats.totalCreditsUsd - summaryStats.totalDebitsUsd;

  poolStats.luxor.netAmount =
    poolStats.luxor.totalCredits - poolStats.luxor.totalDebits;
  poolStats.luxor.netAmountUsd =
    poolStats.luxor.totalCreditsUsd - poolStats.luxor.totalDebitsUsd;

  poolStats.braiins.netAmount =
    poolStats.braiins.totalCredits - poolStats.braiins.totalDebits;
  poolStats.braiins.netAmountUsd =
    poolStats.braiins.totalCreditsUsd - poolStats.braiins.totalDebitsUsd;

  console.log(
    `[Client Transaction History API] Fetched ${allTransactions.length} total transactions`,
  );

  return {
    transactions: allTransactions,
    summary: summaryStats,
    poolBreakdown: poolStats,
    customers,
    warnings,
  };
}

/**
 * GET /api/admin/client-transaction-history
 *
 * Fetches transaction history for all customers or selected customers
 * (admin-only endpoint)
 *
 * Query Parameters:
 *   - customerIds: Comma-separated customer IDs (optional, defaults to all)
 *   - pool: Filter by pool - 'all', 'luxor', 'braiins' (default: 'all')
 *   - type: Filter by transaction type - 'all', 'credit', 'debit' (default: 'all')
 *   - start_date: ISO date string for transaction start (optional, default: 2020-01-01)
 *   - end_date: ISO date string for transaction end (optional, default: today)
 *   - sort: customerName, dateTime (default), pool, type, amount, amountUsd
 *   - order: 'asc' or 'desc' (default)
 *   - page, page_size: which rows to send (default 1 and 20, at most 100)
 *   - refresh: '1' to read the pools again instead of the cached result
 *
 * Response:
 * {
 *   success: boolean,
 *   data: {
 *     transactions: ClientTransaction[],   // one page
 *     pagination: { page, pageSize, total, totalPages },
 *     summary: {
 *       totalCredits: number,
 *       totalDebits: number,
 *       netAmount: number,
 *       totalCreditsUsd: number,
 *       totalDebitsUsd: number,
 *       netAmountUsd: number
 *     },
 *     poolBreakdown: {
 *       luxor: PoolStats,
 *       braiins: PoolStats
 *     },
 *     customers: Customer[]
 *   },
 *   timestamp: string,
 *   error?: string
 * }
 */
export async function GET(request: NextRequest) {
  try {
    // Verify authentication and authorization
    const token = request.cookies.get("token")?.value;
    if (!token) {
      console.log("[Client Transaction History API] Unauthorized - no token");
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let decoded;
    try {
      decoded = await verifyJwtToken(token);
    } catch (error) {
      console.log("[Client Transaction History API] Invalid token:", error);
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Only ADMIN, SUPER_ADMIN, ACCOUNTING, and FRANCHISEE (scoped to their own
    // customers) can access this endpoint
    const userRole = decoded.role;
    if (!isStaffRole(userRole) && userRole !== "FRANCHISEE") {
      console.log(
        `[Client Transaction History API] Forbidden - user role: ${userRole}`,
      );
      return NextResponse.json(
        { error: "Only administrators can access this endpoint" },
        { status: 403 },
      );
    }
    if (isStaffRole(userRole)) {
      const denied = await requireStaffPermission(request, [
        "transaction_history.view",
      ]);
      if (denied) return denied;
    }

    console.log("[Client Transaction History API] Fetching all customers...");

    // Get query parameters
    const url = new URL(request.url);
    const customerIdsParam = url.searchParams.get("customerIds");
    const poolFilter = (url.searchParams.get("pool") || "all").toLowerCase();
    const typeFilter = (url.searchParams.get("type") || "all").toLowerCase();
    const startDateParam = url.searchParams.get("start_date") || "2020-01-01";
    const endDateParam =
      url.searchParams.get("end_date") ||
      new Date().toISOString().split("T")[0];

    // Validate filters
    if (!["all", "luxor", "braiins"].includes(poolFilter)) {
      return NextResponse.json(
        {
          error: "Invalid pool filter. Must be 'all', 'luxor', or 'braiins'",
        },
        { status: 400 },
      );
    }

    if (!["all", "credit", "debit"].includes(typeFilter)) {
      return NextResponse.json(
        {
          error: "Invalid type filter. Must be 'all', 'credit', or 'debit'",
        },
        { status: 400 },
      );
    }

    const sort = url.searchParams.get("sort") || "dateTime";
    const order = url.searchParams.get("order") || "desc";
    if (!Object.hasOwn(SORT_KEYS, sort) || !["asc", "desc"].includes(order)) {
      return NextResponse.json({ error: "Invalid sort" }, { status: 400 });
    }
    const requestedPage = Number(url.searchParams.get("page") || 1);
    const pageSize = Number(
      url.searchParams.get("page_size") || DEFAULT_PAGE_SIZE,
    );
    if (
      !Number.isInteger(requestedPage) ||
      requestedPage < 1 ||
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > MAX_PAGE_SIZE
    ) {
      return NextResponse.json(
        { error: "Invalid page or page_size" },
        { status: 400 },
      );
    }

    // What this caller may see; the cache is keyed by it
    const scope = userRole === "FRANCHISEE" ? decoded.userId : "staff";
    const customerIds = (customerIdsParam ?? "")
      .split(",")
      .filter((id) => id.trim())
      .sort();

    const history = await cached(
      JSON.stringify([
        "transaction-history",
        scope,
        customerIdsParam ? customerIds : null,
        poolFilter,
        typeFilter,
        startDateParam,
        endDateParam,
      ]),
      CACHE_TTL_MS,
      () =>
        loadHistory(
          { id: decoded.userId, role: userRole },
          customerIdsParam ? customerIds : null,
          poolFilter,
          {
            type: typeFilter,
            startDate: startDateParam,
            endDate: endDateParam,
          },
        ),
      { refresh: url.searchParams.get("refresh") === "1" },
    );

    const total = history.transactions.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const transactions = sortTransactions(
      history.transactions,
      sort,
      order,
    ).slice((page - 1) * pageSize, page * pageSize);

    return NextResponse.json(
      {
        success: true,
        data: {
          ...history,
          transactions,
          pagination: { page, pageSize, total, totalPages },
        },
        timestamp: new Date().toISOString(),
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("[Client Transaction History API] Unexpected error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
