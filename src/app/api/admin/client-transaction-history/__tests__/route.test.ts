import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const db = vi.hoisted(() => ({
  user: { findMany: vi.fn() },
  poolAuth: { findMany: vi.fn() },
}));
const luxor = vi.hoisted(() => ({
  request: vi.fn(),
  getTransactions: vi.fn(),
}));
const payouts = vi.hoisted(() => vi.fn());
const verify = vi.hoisted(() => vi.fn());
const permission = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/luxor", () => ({ createLuxorClient: () => luxor }));
vi.mock("@/lib/braiins", () => ({
  createBraiinsClient: (token: string) => ({
    getPayouts: (params: unknown) => payouts(token, params),
  }),
}));
vi.mock("@/lib/jwt", () => ({ verifyJwtToken: verify }));
vi.mock("@/lib/auth/authorization", () => ({
  requireStaffPermission: permission,
}));

import { GET } from "../route";
import { clearTtlCache } from "@/lib/ttlCache";

const customer = (id: string) => ({
  id,
  email: `${id}@example.com`,
  name: id.toUpperCase(),
  companyName: null,
});
const auth = (userId: string, authKey: string, pool = "Luxor") => ({
  userId,
  authKey,
  pool: { name: pool },
});
const tx = (subaccount: string, over: Record<string, unknown> = {}) => ({
  subaccount_name: subaccount,
  transaction_id: `id-${subaccount}`,
  date_time: "2026-01-01T00:00:00Z",
  transaction_type: "credit",
  transaction_category: "Mining",
  currency_amount: 1,
  usd_equivalent: 100,
  ...over,
});
/** One Luxor page holding every row asked for. */
const page = (rows: unknown[], over: Record<string, unknown> = {}) => ({
  transactions: rows,
  pagination: { item_count: rows.length, page_size: 5000, ...over },
});
const forbidden = () => Promise.reject(new Error("permission_denied"));

/** The subaccount names of each transactions call. */
const asked = () =>
  luxor.getTransactions.mock.calls.map(([, p]) => p.subaccount_names);

async function get(query = "") {
  const response = await GET(
    new NextRequest(`http://localhost/api?${query}`, {
      headers: { cookie: "token=x" },
    }),
  );
  const body = await response.json();
  return { status: response.status, body, data: body.data };
}

beforeEach(() => {
  vi.resetAllMocks();
  clearTtlCache();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});

  verify.mockResolvedValue({ userId: "me", role: "ADMIN" });
  permission.mockResolvedValue(null);
  db.user.findMany.mockResolvedValue([customer("ann"), customer("bob")]);
  db.poolAuth.findMany.mockResolvedValue([
    auth("ann", "ann1"),
    auth("bob", "bob1"),
    auth("bob", "token-b", "Braiins"),
  ]);
  luxor.request.mockResolvedValue({
    subaccounts: [{ name: "ann1" }, { name: "bob1" }],
  });
  luxor.getTransactions.mockImplementation(async (_c, p) =>
    page(p.subaccount_names.split(",").map((n: string) => tx(n))),
  );
  payouts.mockResolvedValue({
    onchain: [{ tx_id: "p1", amount_sats: 50_000_000, resolved_at_ts: 0 }],
  });
});

describe("access", () => {
  it("refuses a request with no token", async () => {
    const response = await GET(new NextRequest("http://localhost/api"));

    expect(response.status).toBe(401);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it("refuses a client", async () => {
    verify.mockResolvedValue({ userId: "me", role: "CLIENT" });

    expect((await get()).status).toBe(403);
    expect(luxor.request).not.toHaveBeenCalled();
  });

  it("refuses staff without the permission", async () => {
    permission.mockResolvedValue(NextResponse.json({}, { status: 403 }));

    expect((await get()).status).toBe(403);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it("keeps a franchisee to their own customers, in both queries", async () => {
    verify.mockResolvedValue({ userId: "fran", role: "FRANCHISEE" });

    await get("customerIds=ann");

    const where = expect.objectContaining({
      id: { in: ["ann"] },
      franchisee: { franchiseeId: "fran" },
    });
    expect(db.user.findMany.mock.calls[0][0].where).toEqual(where);
    expect(db.poolAuth.findMany.mock.calls[0][0].where).toEqual({
      user: where,
    });
  });

  it.each(["pool=other", "type=other"])("rejects %s", async (query) => {
    expect((await get(query)).status).toBe(400);
  });
});

describe("results", () => {
  it("combines both pools and totals them", async () => {
    const { data } = await get();

    expect(data.transactions).toHaveLength(3);
    expect(data.summary).toEqual({
      totalCredits: 2,
      totalDebits: 0.5,
      netAmount: 1.5,
      totalCreditsUsd: 200,
      totalDebitsUsd: 0,
      netAmountUsd: 200,
    });
    expect(data.poolBreakdown.braiins).toMatchObject({
      count: 1,
      totalDebits: 0.5,
    });
    expect(data.warnings).toEqual([]);
  });

  it("lists an unknown transaction type but leaves it out of totals", async () => {
    luxor.getTransactions.mockResolvedValue(
      page([tx("ann1", { transaction_type: "other" })]),
    );

    const { data } = await get("pool=luxor");

    expect(data.transactions).toHaveLength(1);
    expect(data.poolBreakdown.luxor.count).toBe(1);
    expect(data.summary.totalCredits).toBe(0);
  });

  it("returns nothing, with no transaction calls, without customers", async () => {
    db.user.findMany.mockResolvedValue([]);
    db.poolAuth.findMany.mockResolvedValue([]);

    const { data } = await get();

    expect(data.transactions).toEqual([]);
    expect(luxor.getTransactions).not.toHaveBeenCalled();
    expect(payouts).not.toHaveBeenCalled();
  });

  it.each([
    ["pool=luxor", 1, 0],
    ["pool=braiins", 0, 1],
  ])("%s asks only that pool", async (query, luxorCalls, braiinsCalls) => {
    await get(query);

    expect(luxor.getTransactions).toHaveBeenCalledTimes(luxorCalls);
    expect(luxor.request).toHaveBeenCalledTimes(luxorCalls);
    expect(payouts).toHaveBeenCalledTimes(braiinsCalls);
  });

  it("passes the dates and type on, and drops payouts for credits", async () => {
    const { data } = await get(
      "type=credit&start_date=2026-02-01&end_date=2026-03-01",
    );

    expect(luxor.getTransactions.mock.calls[0][1]).toMatchObject({
      start_date: "2026-02-01",
      end_date: "2026-03-01",
      transaction_type: "credit",
    });
    expect(payouts).toHaveBeenCalledWith("token-b", {
      from: "2026-02-01",
      to: "2026-03-01",
    });
    expect(data.poolBreakdown.braiins.count).toBe(0);
  });
});

describe("Luxor paging", () => {
  const rows = (pageNumber: number) => [
    tx("ann1", {
      transaction_id: `page-${pageNumber}`,
      date_time: new Date(Date.UTC(2026, 0, pageNumber)).toISOString(),
    }),
  ];
  const ids = (data: { transactions: { transaction_id: string }[] }) =>
    data.transactions.map((t) => t.transaction_id);

  it("fetches the remaining pages together", async () => {
    let running = 0;
    let peak = 0;
    luxor.getTransactions.mockImplementation(async (_c, p) => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setTimeout(r, p.page_number === 2 ? 10 : 1));
      running--;
      return page(rows(p.page_number), { item_count: 12, page_size: 1 });
    });

    const { data } = await get("pool=luxor&order=asc");

    expect(peak).toBe(5);
    expect(ids(data)).toEqual(
      Array.from({ length: 12 }, (_, i) => `page-${i + 1}`),
    );
  });

  it("follows a further page added since the first was counted", async () => {
    luxor.getTransactions.mockImplementation(async (_c, p) =>
      page(rows(p.page_number), {
        item_count: 1,
        next_page_url: p.page_number === 1 ? "next" : null,
      }),
    );

    const { data } = await get("pool=luxor&order=asc");

    expect(ids(data)).toEqual(["page-1", "page-2"]);
  });
});

describe("failures", () => {
  it("asks for an unlisted name alone, so the batch still succeeds", async () => {
    luxor.request.mockResolvedValue({ subaccounts: [{ name: "ann1" }] });
    luxor.getTransactions.mockImplementation(async (_c, p) =>
      p.subaccount_names === "bob1" ? forbidden() : page([tx("ann1")]),
    );

    const { data } = await get("pool=luxor");

    expect(asked().sort()).toEqual(["ann1", "bob1"]);
    expect(data.transactions).toHaveLength(1);
    expect(data.warnings).toEqual([
      'Luxor subaccount "bob1" (bob@example.com) could not be loaded: permission_denied',
    ]);
  });

  it("batches every name when the list cannot be read", async () => {
    luxor.request.mockImplementation(forbidden);

    const { data } = await get("pool=luxor");

    expect(asked()).toEqual(["ann1,bob1"]);
    expect(data.transactions).toHaveLength(2);
  });

  it("retries one name at a time when the batch fails", async () => {
    luxor.getTransactions.mockImplementation(async (_c, p) =>
      p.subaccount_names === "ann1" ? page([tx("ann1")]) : forbidden(),
    );

    const { data } = await get("pool=luxor");

    expect(asked().sort()).toEqual(["ann1", "ann1,bob1", "bob1"]);
    expect(data.transactions).toHaveLength(1);
    expect(data.warnings).toHaveLength(1);
  });

  it("keeps the other customers when one Braiins call fails", async () => {
    db.poolAuth.findMany.mockResolvedValue([
      auth("ann", "bad", "Braiins"),
      auth("bob", "good", "Braiins"),
    ]);
    payouts.mockImplementation(async (token: string) => {
      if (token === "bad") throw new Error("down");
      return {
        lightning: [{ amount_sats: 1, resolved_at_ts: 0 }],
      };
    });

    const { data } = await get("pool=braiins");

    expect(data.transactions).toHaveLength(1);
    expect(data.warnings).toEqual([
      "Braiins payouts for ann@example.com could not be loaded: down",
    ]);
  });

  it("answers 500 when a query fails", async () => {
    db.poolAuth.findMany.mockRejectedValue(new Error("db"));

    expect((await get()).status).toBe(500);
  });
});

describe("sorting and pages", () => {
  /** 45 Luxor rows: day and amount rise together. */
  const many = () =>
    Array.from({ length: 45 }, (_, i) =>
      tx("ann1", {
        transaction_id: `t${String(i).padStart(2, "0")}`,
        date_time: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
        currency_amount: i + 1,
        usd_equivalent: 45 - i,
      }),
    );
  const ids = (data: { transactions: { transaction_id: string }[] }) =>
    data.transactions.map((t) => t.transaction_id);

  beforeEach(() => {
    luxor.getTransactions.mockResolvedValue(page(many()));
  });

  it("sends the newest 20 by default, with totals over every row", async () => {
    const { data } = await get("pool=luxor");

    expect(data.pagination).toEqual({
      page: 1,
      pageSize: 20,
      total: 45,
      totalPages: 3,
    });
    expect(ids(data)).toHaveLength(20);
    expect(ids(data)[0]).toBe("t44");
    expect(data.summary.totalCredits).toBe((45 * 46) / 2);
  });

  it("covers every row once across the pages", async () => {
    const seen: string[] = [];
    for (const n of [1, 2, 3]) {
      seen.push(...ids((await get(`pool=luxor&sort=pool&page=${n}`)).data));
    }

    expect(new Set(seen).size).toBe(45);
    expect(seen).toHaveLength(45);
  });

  it.each([
    ["sort=amount&order=asc", "t00"],
    ["sort=amount&order=desc", "t44"],
    ["sort=amountUsd&order=asc", "t44"],
    ["sort=dateTime&order=asc", "t00"],
  ])("sorts all rows before cutting the page: %s", async (query, first) => {
    const { data } = await get(`pool=luxor&page_size=1&${query}`);

    expect(ids(data)).toEqual([first]);
  });

  it("sorts by text columns", async () => {
    luxor.getTransactions.mockResolvedValue(page([tx("ann1"), tx("bob1")]));

    const { data } = await get("pool=luxor&sort=customerName&order=desc");

    expect(ids(data)).toEqual(["id-bob1", "id-ann1"]);
  });

  it("gives the last page for one past the end", async () => {
    const { data } = await get("pool=luxor&page=99");

    expect(data.pagination.page).toBe(3);
    expect(ids(data)).toHaveLength(5);
  });

  it.each([
    "sort=other",
    "sort=toString",
    "order=up",
    "page=0",
    "page=1.5",
    "page_size=101",
    "page_size=x",
  ])("rejects %s", async (query) => {
    expect((await get(query)).status).toBe(400);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });
});

describe("cache", () => {
  const loads = () => luxor.getTransactions.mock.calls.length;

  it("pages and sorts without reading the pools again", async () => {
    await get();
    await get("page=2&sort=amount&order=asc");

    expect(loads()).toBe(1);
    expect(payouts).toHaveBeenCalledTimes(1);
  });

  it("reads again on refresh, and keeps that result", async () => {
    await get();
    await get("refresh=1");
    await get();

    expect(loads()).toBe(2);
  });

  it("reads again after two minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await get();
    vi.advanceTimersByTime(2 * 60 * 1000 + 1);
    await get();
    vi.useRealTimers();

    expect(loads()).toBe(2);
  });

  it.each(["type=credit", "start_date=2026-01-01", "customerIds=ann"])(
    "keeps %s apart",
    async (query) => {
      await get();
      await get(query);

      expect(loads()).toBe(2);
    },
  );

  it("never shows a franchisee what was loaded for staff", async () => {
    await get();
    verify.mockResolvedValue({ userId: "fran", role: "FRANCHISEE" });
    db.user.findMany.mockResolvedValue([]);
    db.poolAuth.findMany.mockResolvedValue([]);

    const { data } = await get();

    expect(data.transactions).toEqual([]);
    expect(data.customers).toEqual([]);
  });

  it("still checks the permission on a cached result", async () => {
    await get();
    permission.mockResolvedValue(NextResponse.json({}, { status: 403 }));

    expect((await get()).status).toBe(403);
  });

  it("does not keep a failed load", async () => {
    db.poolAuth.findMany.mockRejectedValueOnce(new Error("db"));

    expect((await get()).status).toBe(500);
    expect((await get()).status).toBe(200);
  });
});
