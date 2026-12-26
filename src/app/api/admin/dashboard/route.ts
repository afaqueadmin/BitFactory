import { NextRequest, NextResponse } from "next/server";
import { authorizeStaff } from "@/lib/auth/authorization";
import { prisma } from "@/lib/prisma";
import { BILLED_CUSTOMER_ROLES } from "@/lib/customerRoles";
import { NON_BALANCE_PAYMENT_TYPES } from "@/lib/accounting/paymentTypes";
import {
  createLuxorClient,
  SubaccountsResponse,
  Worker,
  Subaccount,
} from "@/lib/luxor";
import { BraiinsClient } from "@/lib/braiins";
import { franchiseeUserFilter } from "@/lib/franchiseeScope";
import { countDistinctWorkers, workerOwnerKeyFn } from "@/lib/luxorSubaccounts";
import { fetchLiveBtcPrice } from "@/lib/services/btcPriceService";
import { DASHBOARD_CARD_PERMISSIONS } from "@/lib/auth/permissions";
import { pickDashboardFields } from "@/lib/auth/dashboardFields";
import {
  customerBalanceTotals,
  hardwareCost,
  hardwareRevenue,
  hardwareRevenuePending,
  hostingCost,
  hostingRevenue,
  securityDepositOutstanding,
} from "@/lib/accounting/dashboardTotals";

interface PoolData {
  workers: {
    activeWorkers: number;
    inactiveWorkers: number;
    totalWorkers: number;
  };
  hashrate_5m: number; // TH/s (5 minute average)
  hashrate_24h: number; // TH/s (24 hour average)
  uptime_24h: number; // percentage (0-100)
  minedRevenue: number; // BTC
}

interface DashboardStats {
  // Database-backed stats
  miners: {
    active: number;
    inactive: number;
    actionRequired: number;
    poolBreakdown?: {
      luxor?: {
        active: number;
        inactive: number;
        actionRequired: number;
        dbCount: number;
      };
      braiins?: {
        active: number;
        inactive: number;
        actionRequired: number;
        dbCount: number;
      };
    };
  };
  spaces: {
    free: number;
    used: number;
  };
  customers: {
    total: number;
    active: number;
    inactive: number;
  };
  // Luxor-backed stats
  luxor: PoolData & {
    poolAccounts: {
      total: number;
      active: number;
      inactive: number;
    };
    power: {
      totalPower: number; // kW from miners
      usedPower: number; // kW from used miners
      availablePower: number; // kW from spaces
    };
  };
  // Braiins-backed stats (single-user API, no pool accounts)
  braiins?: PoolData & {
    power: {
      totalPower: number; // kW from miners
      usedPower: number; // kW from used miners
      availablePower: number; // kW from spaces
    };
  };
  // Combined stats (aggregated from all pools)
  combined?: PoolData & {
    poolAccounts?: {
      total: number;
      active: number;
      inactive: number;
    };
    power: {
      totalPower: number; // kW from miners
      usedPower: number; // kW from used miners
      availablePower: number; // kW from spaces
    };
  };
  // Financial stats
  financial: {
    totalCustomerBalance: number; // USD
    monthlyRevenue: number; // USD (from cost payments)
    totalMinedRevenue: number; // BTC from Luxor
    braiinsMinedRevenue?: number; // BTC from Braiins
    combinedMinedRevenue?: number; // Combined BTC from all pools
    // Self-mining (segment = SELF_MINING) stats
    selfMiningRevenueBtc: number; // BTC mined, all-time, Luxor + Braiins combined
    selfMiningLuxorRevenueBtc: number; // BTC mined, all-time, Luxor only
    selfMiningBraiinsRevenueBtc: number; // BTC mined, all-time, Braiins only
    selfMiningRevenueUsd: number; // selfMiningRevenueBtc * current BTC price
    selfMiningHostingCost: number; // USD, sum of issued electricity invoices (not split by pool)
    selfMiningProfitUsd: number; // selfMiningRevenueUsd - selfMiningHostingCost
    // Mined BTC minus self-mining, per pool filter on the page
    customerMinedRevenue: { total: number; luxor: number; braiins: number };
  };
  balances?: Awaited<ReturnType<typeof customerBalanceTotals>>;
  // USD company totals for the finance cards
  finance?: {
    hostingRevenue: number;
    hostingCost: number;
    hostingProfit: number;
    hardwareRevenue: number;
    hardwareRevenuePending: number;
    hardwareCost: number;
    securityDeposit: number;
    hardwareProfit: number;
  };
  // Status
  warnings: string[];
}

type AdminUser = { id: string; role: string };

const POWER_PER_MINER = 3.55;
const MAX_MINERS = 120;
const TOTAL_POWER = Number((MAX_MINERS * POWER_PER_MINER).toFixed(2));
/** Braiins has one token per customer: how many profiles to request at once. */
const BRAIINS_CONCURRENCY = 5;

// Luxor is called directly rather than through /api/luxor: that route would
// add an HTTP round trip, a token check and permission queries to every call.
const luxor = () => createLuxorClient("admin-dashboard");

/** All subaccount names Luxor currently lists. */
async function listLiveLuxorSubaccounts(): Promise<Set<string>> {
  const client = luxor();
  const names = new Set<string>();
  let page = 1;
  let hasMore = true;
  while (hasMore) {
    const data = await client.request<SubaccountsResponse>(
      "/pool/subaccounts",
      {
        page_number: page++,
        page_size: 100,
      },
    );
    data.subaccounts.forEach((s: Subaccount) => names.add(s.name));
    hasMore = !!data.pagination?.next_page_url;
  }
  return names;
}

/**
 * The tracked-customer Luxor subaccount names: our PoolAuth rows (which
 * subaccount belongs to which customer), narrowed to those Luxor still lists
 * so a renamed or removed one isn't counted.
 */
async function getTrackedLuxorSubaccounts(
  currentUser: AdminUser,
): Promise<string[]> {
  const rows = await prisma.poolAuth.findMany({
    where: {
      pool: { name: "Luxor" },
      user: { ...franchiseeUserFilter(currentUser) },
    },
    select: { authKey: true },
  });
  const dbNames = Array.from(new Set(rows.map((r) => r.authKey)));
  if (dbNames.length === 0) return [];

  try {
    const liveNames = await listLiveLuxorSubaccounts();
    return dbNames.filter((name) => liveNames.has(name));
  } catch (error) {
    // Live check unavailable: better the DB list than zero subaccounts.
    console.error("[Admin Dashboard] Error listing Luxor subaccounts:", error);
    return dbNames;
  }
}

/**
 * Pool-account stats from the workers list. "Active" means the subaccount has
 * at least one worker Luxor reports as ACTIVE; there's no other liveness
 * signal for a subaccount as a whole.
 */
function derivePoolAccountStats(
  subaccountNames: string[],
  workers: Worker[],
): { total: number; active: number; inactive: number } {
  const activeNames = new Set(
    workers.filter((w) => w.status === "ACTIVE").map((w) => w.subaccount_name),
  );
  const total = subaccountNames.length;
  const active = subaccountNames.filter((name) => activeNames.has(name)).length;
  return { total, active, inactive: total - active };
}

/** Luxor workers of the given subaccounts; null if Luxor couldn't be read. */
async function fetchLuxorWorkers(subaccountNames: string[]) {
  if (subaccountNames.length === 0) {
    return { active: 0, inactive: 0, workers: [] as Worker[] };
  }
  try {
    const [data, ownerKey] = await Promise.all([
      luxor().getWorkers("BTC", {
        subaccount_names: subaccountNames.join(","),
        page_number: 1,
        page_size: 1000,
      }),
      workerOwnerKeyFn(subaccountNames),
    ]);
    const workers = data.workers || [];
    // Not total_active/total_inactive: those count a miner that moved
    // between a customer's subaccounts twice (old entry stays INACTIVE).
    return { ...countDistinctWorkers(workers, ownerKey), workers };
  } catch (error) {
    console.error("[Admin Dashboard] Error fetching workers:", error);
    return null;
  }
}

/** Hashrate (PH/s) and uptime (%) of the given subaccounts. */
async function fetchLuxorSummary(subaccountNames: string[]) {
  try {
    const data = await luxor().getSummary("BTC", {
      subaccount_names: subaccountNames.join(","),
    });
    return {
      hashrate_5m: (parseFloat(data.hashrate_5m) || 0) / 1e15, // H/s to PH/s
      hashrate_24h: (parseFloat(data.hashrate_24h) || 0) / 1e15,
      uptime_24h: (data.uptime_24h || 0) * 100,
    };
  } catch (error) {
    console.error("[Admin Dashboard] Error fetching summary:", error);
    return null;
  }
}

/** All-time BTC revenue (from 2025-01-01) of the given subaccounts. */
async function fetchLuxorRevenue(
  subaccountNames: string[],
): Promise<number | null> {
  if (subaccountNames.length === 0) return 0;
  try {
    // Yesterday: Luxor rejects an end date that isn't in the past.
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const data = await luxor().getRevenue("BTC", {
      subaccount_names: subaccountNames.join(","),
      start_date: "2025-01-01",
      end_date: new Intl.DateTimeFormat("en-CA").format(yesterday),
    });
    return data.revenue.reduce((sum, day) => sum + day.revenue.revenue, 0);
  } catch (error) {
    console.error("[Admin Dashboard] Error fetching revenue:", error);
    return null;
  }
}

/** Current BTC/USD price, or null if every provider failed. */
async function fetchCurrentBtcPriceUsd(): Promise<number | null> {
  try {
    const data = await fetchLiveBtcPrice();
    return Number.isFinite(data.price) && data.price > 0 ? data.price : null;
  } catch (error) {
    console.error("[Admin Dashboard] Error fetching BTC price:", error);
    return null;
  }
}

/** Workers, hashrate (PH/s) and all-time reward of one Braiins token. */
async function fetchBraiinsProfile(token: string) {
  try {
    if (!token) return null;
    const client = new BraiinsClient(token, "admin-dashboard");
    const btc = (await client.getUserProfile())?.btc;
    if (!btc) return null;
    const revenue = parseFloat(btc.all_time_reward || "0");
    return {
      hashrate_5m: (btc.hash_rate_5m || 0) / 1000000, // Gh/s to PH/s
      hashrate_24h: (btc.hash_rate_24h || 0) / 1000000,
      activeWorkers: btc.ok_workers || 0,
      inactiveWorkers:
        (btc.off_workers || 0) +
        (btc.dis_workers || 0) +
        (btc.low_workers || 0),
      revenue: Number.isFinite(revenue) ? revenue : 0,
    };
  } catch (error) {
    console.error("[Admin Dashboard] Error fetching Braiins profile:", error);
    return null;
  }
}

/**
 * fetchBraiinsProfile for one request's lifetime: each token is asked for
 * once however many cards need it, a few tokens at a time.
 */
function braiinsProfileLoader() {
  const profiles = new Map<string, ReturnType<typeof fetchBraiinsProfile>>();
  const waiting: (() => void)[] = [];
  let running = 0;

  const run = async (token: string) => {
    // A finishing request hands its slot straight to the next in line.
    if (running < BRAIINS_CONCURRENCY) running++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await fetchBraiinsProfile(token);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };

  return (token: string) => {
    let profile = profiles.get(token);
    if (!profile) profiles.set(token, (profile = run(token)));
    return profile;
  };
}

type BraiinsProfileLoader = ReturnType<typeof braiinsProfileLoader>;

/**
 * Every customer's Braiins token. Workers only count for users with a Braiins
 * miner with us (a miner moved to Luxor stays listed on Braiins as "off");
 * revenue and hashrate count for everyone.
 */
function findBraiinsAccounts() {
  return prisma.poolAuth.findMany({
    where: { pool: { name: "Braiins" } },
    select: {
      authKey: true,
      user: {
        select: {
          _count: {
            select: {
              miners: {
                where: { isDeleted: false, pool: { name: "Braiins" } },
              },
            },
          },
        },
      },
    },
  });
}

type BraiinsAccounts = ReturnType<typeof findBraiinsAccounts>;

const countAutoMiners = (poolName: string) =>
  prisma.miner.count({
    where: { pool: { name: poolName }, status: "AUTO", isDeleted: false },
  });

/** Miners card, Luxor: our AUTO miners against Luxor's live workers. */
async function luxorMinerStats(
  workersPromise: ReturnType<typeof fetchLuxorWorkers>,
) {
  try {
    const [dbCount, workers] = await Promise.all([
      countAutoMiners("Luxor"),
      workersPromise,
    ]);
    const active = workers?.active ?? 0;
    return {
      active,
      inactive: workers?.inactive ?? 0,
      actionRequired: Math.max(0, dbCount - active), // orphans
      dbCount,
    };
  } catch (error) {
    console.error("[Admin Dashboard] Error fetching Luxor miners:", error);
    return null;
  }
}

/** Miners card, Braiins. */
async function braiinsMinerStats(
  accountsPromise: BraiinsAccounts,
  loadProfile: BraiinsProfileLoader,
) {
  try {
    const [pool, dbCount, accounts] = await Promise.all([
      prisma.pool.findUnique({
        where: { name: "Braiins" },
        select: { id: true },
      }),
      countAutoMiners("Braiins"),
      accountsPromise,
    ]);
    if (!pool) return null;

    const profiles = await Promise.all(
      accounts
        .filter((a) => a.user._count.miners > 0)
        .map((a) => loadProfile(a.authKey)),
    );
    let active = 0;
    let inactive = 0;
    for (const p of profiles) {
      active += p?.activeWorkers ?? 0;
      inactive += p?.inactiveWorkers ?? 0;
    }
    return {
      active,
      inactive,
      actionRequired: Math.max(0, dbCount - active),
      dbCount,
    };
  } catch (error) {
    console.error("[Admin Dashboard] Error fetching Braiins miners:", error);
    return null;
  }
}

/** Braiins pool cards, summed over all customers; undefined with no data. */
async function braiinsPoolStats(
  accountsPromise: BraiinsAccounts,
  loadProfile: BraiinsProfileLoader,
) {
  const warnings: string[] = [];
  try {
    const accounts = await accountsPromise;
    const profiles = await Promise.all(
      accounts.map((a) => loadProfile(a.authKey)),
    );

    const totals = {
      activeWorkers: 0,
      inactiveWorkers: 0,
      hashrate_5m: 0,
      hashrate_24h: 0,
      revenue: 0,
    };
    let fetchedAny = false;
    profiles.forEach((p, i) => {
      if (!p) return;
      fetchedAny = true;
      if (accounts[i].user._count.miners > 0) {
        totals.activeWorkers += p.activeWorkers;
        totals.inactiveWorkers += p.inactiveWorkers;
      }
      totals.hashrate_5m += p.hashrate_5m;
      totals.hashrate_24h += p.hashrate_24h;
      totals.revenue += p.revenue;
    });

    // Not gated on worker counts: a customer kept on Braiins only for
    // earnings history has 0 counted workers but real revenue.
    return { totals: fetchedAny ? totals : undefined, warnings };
  } catch (error) {
    console.error("[Admin Dashboard] Error fetching Braiins stats:", error);
    warnings.push("Failed to fetch Braiins statistics");
    return { totals: undefined, warnings };
  }
}

/** Self-mining cards (segment = SELF_MINING, all pools). */
async function selfMiningStats(loadProfile: BraiinsProfileLoader) {
  const stats = {
    revenueBtc: 0,
    luxorRevenueBtc: 0,
    braiinsRevenueBtc: 0,
    revenueUsd: 0,
    hostingCost: 0,
    profitUsd: 0,
    warnings: [] as string[],
  };
  try {
    const selfMiningKeys = async (poolName: string) => {
      const rows = await prisma.poolAuth.findMany({
        where: {
          pool: { name: poolName },
          user: { segment: "SELF_MINING", isDeleted: false },
        },
        select: { authKey: true },
      });
      return Array.from(new Set(rows.map((r) => r.authKey)));
    };

    const [luxorRevenue, braiinsProfiles, btcPriceUsd, hostingCostSum] =
      await Promise.all([
        selfMiningKeys("Luxor").then(fetchLuxorRevenue),
        selfMiningKeys("Braiins").then((keys) =>
          Promise.all(keys.map(loadProfile)),
        ),
        fetchCurrentBtcPriceUsd(),
        prisma.invoice.aggregate({
          where: {
            invoiceType: "ELECTRICITY_CHARGES",
            status: { not: "DRAFT" },
            user: { segment: "SELF_MINING", isDeleted: false },
          },
          _sum: { totalAmount: true },
        }),
      ]);

    stats.luxorRevenueBtc = luxorRevenue || 0;
    stats.braiinsRevenueBtc = braiinsProfiles.reduce(
      (sum, p) => sum + (p?.revenue || 0),
      0,
    );
    stats.revenueBtc = stats.luxorRevenueBtc + stats.braiinsRevenueBtc;
    stats.hostingCost = Number(hostingCostSum._sum.totalAmount || 0);
    if (btcPriceUsd) {
      stats.revenueUsd = stats.revenueBtc * btcPriceUsd;
    } else {
      stats.warnings.push(
        "Failed to fetch live BTC price - Self Mining Revenue (USD) and Profit may be inaccurate",
      );
    }
    stats.profitUsd = stats.revenueUsd - stats.hostingCost;
  } catch (error) {
    console.error(
      "[Admin Dashboard] Error computing self-mining stats:",
      error,
    );
    stats.warnings.push("Failed to compute self-mining statistics");
  }
  return stats;
}

/** Billed customers, and how many have a running (AUTO) miner. */
async function customerCounts(currentUser: AdminUser) {
  const where = {
    role: { in: BILLED_CUSTOMER_ROLES },
    isDeleted: false,
    poolAuths: { none: { authKey: { contains: "_test" } } },
    ...franchiseeUserFilter(currentUser),
  };
  const [total, active] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.count({
      where: { ...where, miners: { some: { status: "AUTO" } } },
    }),
  ]);
  return { total, active, inactive: total - active };
}

/**
 * Hosted customer balance and last-30-days revenue (both exclude self-mining
 * users).
 */
async function balanceSums() {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [balance, monthly] = await Promise.all([
    prisma.costPayment.aggregate({
      where: {
        type: { notIn: NON_BALANCE_PAYMENT_TYPES },
        isDeleted: false,
        user: { isDeleted: false, segment: { not: "SELF_MINING" } },
      },
      _sum: { amount: true },
    }),
    prisma.costPayment.aggregate({
      where: {
        type: { in: ["ELECTRICITY_CHARGES", "ADJUSTMENT"] },
        createdAt: { gte: thirtyDaysAgo },
        isDeleted: false,
        user: { segment: { not: "SELF_MINING" } },
      },
      _sum: { amount: true },
    }),
  ]);
  return {
    totalCustomerBalance: balance._sum.amount || 0,
    // Multiply by -1 to show revenue as positive
    monthlyRevenue: monthly._sum.amount ? monthly._sum.amount * -1 : 0,
  };
}

/** USD company totals for the finance cards. */
async function financeCardTotals(): Promise<DashboardStats["finance"]> {
  const [hostRev, hostCost, hwRev, hwPending, hwCost, deposit] =
    await Promise.all([
      hostingRevenue(),
      hostingCost(),
      hardwareRevenue(),
      hardwareRevenuePending(),
      hardwareCost(),
      securityDepositOutstanding(),
    ]);
  return {
    hostingRevenue: hostRev,
    hostingCost: hostCost,
    // As before: no revenue yet shows a profit of 0, not minus the cost.
    hostingProfit: hostRev ? hostRev - hostCost : 0,
    hardwareRevenue: hwRev,
    hardwareRevenuePending: hwPending,
    hardwareCost: hwCost,
    securityDeposit: deposit,
    hardwareProfit: hwRev ? hwRev - hwCost : 0,
  };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await authorizeStaff(request, DASHBOARD_CARD_PERMISSIONS);
    if ("response" in auth) return auth.response;
    const user = { id: auth.userId, role: auth.role };

    // Compute only the card groups the caller holds a card in;
    // pickDashboardFields then drops every field of a card they lack.
    const holdsGroup = (group: string) =>
      [...auth.permissions].some((p) => p.startsWith(`${group}.`));
    const ops = holdsGroup("dashboard_operations");
    const cust = holdsGroup("dashboard_customers");
    const mining = holdsGroup("dashboard_mining");
    const balances = holdsGroup("dashboard_balances");
    const finance = holdsGroup("dashboard_finance");

    // Everything below starts at once. Data several cards need is requested
    // once and shared as a promise.
    const loadBraiinsProfile = braiinsProfileLoader();
    const subaccountsPromise =
      ops || cust || mining
        ? getTrackedLuxorSubaccounts(user).catch((error) => {
            console.error(
              "[Admin Dashboard] Error fetching subaccount names:",
              error,
            );
            return [] as string[];
          })
        : Promise.resolve([] as string[]);
    const workersPromise =
      ops || cust
        ? subaccountsPromise.then(fetchLuxorWorkers)
        : Promise.resolve(null);
    const braiinsAccounts =
      ops || mining
        ? findBraiinsAccounts()
        : (Promise.resolve([]) as unknown as BraiinsAccounts);

    const [
      subaccountNames,
      workers,
      summary,
      luxorRevenue,
      luxorMinersStats,
      braiinsMinersStats,
      braiins,
      selfMining,
      freeSpaces,
      usedSpaces,
      autoMinersCount,
      customers,
      sums,
      balanceTotals,
      financeTotals,
    ] = await Promise.all([
      subaccountsPromise,
      workersPromise,
      ops
        ? subaccountsPromise.then((names) =>
            names.length > 0 ? fetchLuxorSummary(names) : null,
          )
        : null,
      mining ? subaccountsPromise.then(fetchLuxorRevenue) : null,
      ops ? luxorMinerStats(workersPromise) : null,
      ops ? braiinsMinerStats(braiinsAccounts, loadBraiinsProfile) : null,
      ops || mining
        ? braiinsPoolStats(braiinsAccounts, loadBraiinsProfile)
        : null,
      mining ? selfMiningStats(loadBraiinsProfile) : null,
      ops ? prisma.space.count({ where: { status: "AVAILABLE" } }) : 0,
      ops ? prisma.space.count({ where: { status: "OCCUPIED" } }) : 0,
      ops
        ? prisma.miner
            .count({ where: { status: "AUTO", isDeleted: false } })
            .catch((error) => {
              console.error(
                "[Admin Dashboard] Error calculating power from miners:",
                error,
              );
              return 0;
            })
        : 0,
      cust ? customerCounts(user) : { total: 0, active: 0, inactive: 0 },
      balances ? balanceSums() : { totalCustomerBalance: 0, monthlyRevenue: 0 },
      balances ? customerBalanceTotals(user) : undefined,
      finance ? financeCardTotals() : undefined,
    ]);

    const warnings: string[] = [];
    if ((ops || cust) && subaccountNames.length === 0) {
      warnings.push("No Luxor subaccounts configured for any users");
    }
    warnings.push(
      ...(selfMining?.warnings ?? []),
      ...(braiins?.warnings ?? []),
    );

    const usedPower = Number((autoMinersCount * POWER_PER_MINER).toFixed(2));
    const power = {
      totalPower: TOTAL_POWER,
      usedPower,
      availablePower: Number((TOTAL_POWER - usedPower).toFixed(2)),
    };

    const luxorStats: DashboardStats["luxor"] = {
      poolAccounts:
        workers && subaccountNames.length > 0
          ? derivePoolAccountStats(subaccountNames, workers.workers)
          : { total: 0, active: 0, inactive: 0 },
      workers: {
        activeWorkers: workers?.active ?? 0,
        inactiveWorkers: workers?.inactive ?? 0,
        totalWorkers: (workers?.active ?? 0) + (workers?.inactive ?? 0),
      },
      hashrate_5m: summary?.hashrate_5m ?? 0,
      hashrate_24h: summary?.hashrate_24h ?? 0,
      uptime_24h: summary?.uptime_24h ?? 0,
      minedRevenue: luxorRevenue ?? 0,
      power,
    };

    const b = braiins?.totals;
    const braiinsStats: DashboardStats["braiins"] = b && {
      workers: {
        activeWorkers: b.activeWorkers,
        inactiveWorkers: b.inactiveWorkers,
        totalWorkers: b.activeWorkers + b.inactiveWorkers,
      },
      hashrate_5m: b.hashrate_5m,
      hashrate_24h: b.hashrate_24h,
      uptime_24h: 0, // Braiins doesn't provide uptime
      minedRevenue: b.revenue,
      power,
    };

    const combinedStats: DashboardStats["combined"] = braiinsStats && {
      workers: {
        activeWorkers:
          luxorStats.workers.activeWorkers + braiinsStats.workers.activeWorkers,
        inactiveWorkers:
          luxorStats.workers.inactiveWorkers +
          braiinsStats.workers.inactiveWorkers,
        totalWorkers:
          luxorStats.workers.totalWorkers + braiinsStats.workers.totalWorkers,
      },
      hashrate_5m: luxorStats.hashrate_5m + braiinsStats.hashrate_5m,
      hashrate_24h: luxorStats.hashrate_24h + braiinsStats.hashrate_24h,
      uptime_24h: luxorStats.uptime_24h, // Luxor's: Braiins has none
      minedRevenue: luxorStats.minedRevenue + braiinsStats.minedRevenue,
      power,
    };

    // Same fallbacks the page used: a pool with no data falls back to Luxor.
    const netMined = (pool: PoolData | undefined, selfMined: number) =>
      Math.max(0, (pool ?? luxorStats).minedRevenue - selfMined);

    const stats: DashboardStats = {
      balances: balanceTotals,
      finance: financeTotals,
      miners: {
        active:
          (luxorMinersStats?.active || 0) + (braiinsMinersStats?.active || 0),
        inactive:
          (luxorMinersStats?.inactive || 0) +
          (braiinsMinersStats?.inactive || 0),
        actionRequired:
          (luxorMinersStats?.actionRequired || 0) +
          (braiinsMinersStats?.actionRequired || 0),
        poolBreakdown: {
          luxor: luxorMinersStats ?? undefined,
          braiins: braiinsMinersStats ?? undefined,
        },
      },
      spaces: { free: freeSpaces, used: usedSpaces },
      customers,
      luxor: luxorStats,
      braiins: braiinsStats,
      combined: combinedStats,
      financial: {
        ...sums,
        totalMinedRevenue: luxorStats.minedRevenue,
        braiinsMinedRevenue: braiinsStats?.minedRevenue || 0,
        combinedMinedRevenue: (combinedStats ?? luxorStats).minedRevenue,
        selfMiningRevenueBtc: selfMining?.revenueBtc ?? 0,
        selfMiningLuxorRevenueBtc: selfMining?.luxorRevenueBtc ?? 0,
        selfMiningBraiinsRevenueBtc: selfMining?.braiinsRevenueBtc ?? 0,
        selfMiningRevenueUsd: selfMining?.revenueUsd ?? 0,
        selfMiningHostingCost: selfMining?.hostingCost ?? 0,
        selfMiningProfitUsd: selfMining?.profitUsd ?? 0,
        customerMinedRevenue: {
          total: netMined(combinedStats, selfMining?.revenueBtc ?? 0),
          luxor: netMined(luxorStats, selfMining?.luxorRevenueBtc ?? 0),
          braiins: netMined(braiinsStats, selfMining?.braiinsRevenueBtc ?? 0),
        },
      },
      warnings,
    };

    return NextResponse.json({
      success: true,
      data: pickDashboardFields(
        stats as unknown as Record<string, unknown>,
        auth.permissions,
      ),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[Admin Dashboard] Error fetching stats:", error);
    return NextResponse.json(
      {
        error: "Failed to fetch dashboard statistics",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}
