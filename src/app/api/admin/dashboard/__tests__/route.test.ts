import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import {
  DASHBOARD_CARD_PERMISSIONS,
  type Permission,
} from "@/lib/auth/permissions";

const db = vi.hoisted(() => ({
  poolAuth: { findMany: vi.fn() },
  pool: { findUnique: vi.fn() },
  miner: { count: vi.fn() },
  space: { count: vi.fn() },
  user: { count: vi.fn() },
  costPayment: { aggregate: vi.fn() },
  invoice: { aggregate: vi.fn() },
}));
const luxor = vi.hoisted(() => ({
  request: vi.fn(),
  getWorkers: vi.fn(),
  getSummary: vi.fn(),
  getRevenue: vi.fn(),
}));
const createLuxorClient = vi.hoisted(() => vi.fn());
const braiinsProfile = vi.hoisted(() => vi.fn());
const price = vi.hoisted(() => vi.fn());
const authorize = vi.hoisted(() => vi.fn());
const totals = vi.hoisted(() => ({
  customerBalanceTotals: vi.fn(),
  hostingRevenue: vi.fn(),
  hostingCost: vi.fn(),
  hardwareRevenue: vi.fn(),
  hardwareRevenuePending: vi.fn(),
  hardwareCost: vi.fn(),
  securityDepositOutstanding: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/luxor", () => ({ createLuxorClient }));
vi.mock("@/lib/braiins", () => ({
  BraiinsClient: class {
    constructor(private token: string) {}
    getUserProfile() {
      return braiinsProfile(this.token);
    }
  },
}));
vi.mock("@/lib/services/btcPriceService", () => ({ fetchLiveBtcPrice: price }));
vi.mock("@/lib/auth/authorization", () => ({ authorizeStaff: authorize }));
vi.mock("@/lib/accounting/dashboardTotals", () => totals);

import { GET } from "../route";

// ---------------------------------------------------------------------------
// The fake world each test starts from, and can change before calling GET.
// ---------------------------------------------------------------------------

interface Account {
  authKey: string;
  /** Braiins miners the owner has with us. */
  miners: number;
}

let world: {
  luxorNames: string[];
  selfLuxorNames: string[];
  braiins: Account[];
  selfBraiinsKeys: string[];
  braiinsPoolExists: boolean;
};

const btc = (over: Record<string, unknown> = {}) => ({
  btc: {
    ok_workers: 4,
    off_workers: 1,
    dis_workers: 1,
    low_workers: 1,
    hash_rate_5m: 2_000_000, // Gh/s = 2 PH/s
    hash_rate_24h: 3_000_000,
    all_time_reward: "1.5",
    ...over,
  },
});

const worker = (name: string, subaccount: string, status: string) => ({
  name,
  subaccount_name: subaccount,
  status,
  hashrate: 1,
});

const revenueDays = (...values: number[]) => ({
  revenue: values.map((revenue) => ({ revenue: { revenue } })),
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});

  world = {
    luxorNames: ["alpha", "beta"],
    selfLuxorNames: ["self"],
    braiins: [
      { authKey: "tok-a", miners: 2 },
      { authKey: "tok-b", miners: 0 },
    ],
    selfBraiinsKeys: ["tok-b"],
    braiinsPoolExists: true,
  };

  db.poolAuth.findMany.mockImplementation(async ({ where }) => {
    // workerOwnerKeyFn: who owns each subaccount
    if (where.authKey) {
      return where.authKey.in.map((authKey: string) => ({
        authKey,
        userId: `owner-${authKey}`,
      }));
    }
    const selfMining = where.user?.segment === "SELF_MINING";
    if (where.pool.name === "Luxor") {
      const names = selfMining ? world.selfLuxorNames : world.luxorNames;
      return names.map((authKey) => ({ authKey }));
    }
    if (selfMining) {
      return world.selfBraiinsKeys.map((authKey) => ({ authKey }));
    }
    return world.braiins.map((a) => ({
      authKey: a.authKey,
      user: { _count: { miners: a.miners } },
    }));
  });
  db.pool.findUnique.mockImplementation(async () =>
    world.braiinsPoolExists ? { id: "braiins-pool" } : null,
  );
  db.miner.count.mockImplementation(async ({ where }) => {
    if (where.pool?.name === "Luxor") return 10;
    if (where.pool?.name === "Braiins") return 6;
    return 20; // every AUTO miner, for power
  });
  db.space.count.mockImplementation(async ({ where }) =>
    where.status === "AVAILABLE" ? 3 : 9,
  );
  db.user.count.mockImplementation(async ({ where }) => (where.miners ? 5 : 8));
  db.costPayment.aggregate.mockImplementation(async ({ where }) => ({
    _sum: { amount: where.createdAt ? -250 : 900 },
  }));
  db.invoice.aggregate.mockResolvedValue({ _sum: { totalAmount: 1000 } });

  createLuxorClient.mockReturnValue(luxor);
  luxor.request.mockResolvedValue({
    subaccounts: ["alpha", "beta", "other"].map((name) => ({ name })),
    pagination: { next_page_url: null },
  });
  luxor.getWorkers.mockResolvedValue({
    workers: [
      worker("m1", "alpha", "ACTIVE"),
      worker("m2", "alpha", "ACTIVE"),
      worker("m3", "beta", "INACTIVE"),
    ],
  });
  luxor.getSummary.mockResolvedValue({
    hashrate_5m: "4000000000000000", // H/s = 4 PH/s
    hashrate_24h: "5000000000000000",
    uptime_24h: 0.5,
  });
  luxor.getRevenue.mockImplementation(async (_c, params) =>
    params.subaccount_names === "self"
      ? revenueDays(0.25, 0.25)
      : revenueDays(4, 6),
  );
  braiinsProfile.mockImplementation(async () => btc());
  price.mockResolvedValue({ price: 100 });

  totals.customerBalanceTotals.mockResolvedValue({
    totalPositiveBalance: 70,
    totalNegativeBalance: -30,
    positiveCustomerCount: 2,
    negativeCustomerCount: 1,
  });
  totals.hostingRevenue.mockResolvedValue(100);
  totals.hostingCost.mockResolvedValue(40);
  totals.hardwareRevenue.mockResolvedValue(80);
  totals.hardwareRevenuePending.mockResolvedValue(15);
  totals.hardwareCost.mockResolvedValue(50);
  totals.securityDepositOutstanding.mockResolvedValue(25);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const group = (name: string) =>
  DASHBOARD_CARD_PERMISSIONS.filter((p) => p.startsWith(`dashboard_${name}.`));

async function get(
  permissions: readonly Permission[] = DASHBOARD_CARD_PERMISSIONS,
) {
  authorize.mockResolvedValue({
    userId: "me",
    role: "ADMIN",
    permissions: new Set(permissions),
  });
  const response = await GET(
    new NextRequest("http://localhost/api/admin/dashboard"),
  );
  const body = await response.json();
  return { status: response.status, body, data: body.data };
}

const down = () => Promise.reject(new Error("down"));
const callsFor = (token: string) =>
  braiinsProfile.mock.calls.filter(([t]) => t === token).length;

// ---------------------------------------------------------------------------

describe("authorization", () => {
  it("returns the refusal and reads nothing", async () => {
    authorize.mockResolvedValue({
      response: NextResponse.json({ error: "no" }, { status: 403 }),
    });

    const response = await GET(new NextRequest("http://localhost/x"));

    expect(response.status).toBe(403);
    expect(db.poolAuth.findMany).not.toHaveBeenCalled();
    expect(luxor.getWorkers).not.toHaveBeenCalled();
    expect(braiinsProfile).not.toHaveBeenCalled();
  });

  it("asks for any one of the dashboard card permissions", async () => {
    await get();

    expect(authorize).toHaveBeenCalledWith(
      expect.anything(),
      DASHBOARD_CARD_PERMISSIONS,
    );
  });
});

describe("with every card", () => {
  it("returns each figure", async () => {
    const { status, data } = await get();

    expect(status).toBe(200);
    expect(data.warnings).toEqual([]);
    expect(data.miners).toEqual({
      active: 6, // Luxor 2 + Braiins 4
      inactive: 4, // Luxor 1 + Braiins 3
      actionRequired: 10, // Luxor 10 - 2, Braiins 6 - 4
      poolBreakdown: {
        luxor: { active: 2, inactive: 1, actionRequired: 8, dbCount: 10 },
        braiins: { active: 4, inactive: 3, actionRequired: 2, dbCount: 6 },
      },
    });
    expect(data.spaces).toEqual({ free: 3, used: 9 });
    expect(data.customers).toEqual({ total: 8, active: 5, inactive: 3 });

    const power = { totalPower: 426, usedPower: 71, availablePower: 355 };
    expect(data.luxor).toEqual({
      poolAccounts: { total: 2, active: 1, inactive: 1 },
      workers: { activeWorkers: 2, inactiveWorkers: 1, totalWorkers: 3 },
      hashrate_5m: 4,
      hashrate_24h: 5,
      uptime_24h: 50,
      power,
    });
    expect(data.braiins).toEqual({
      // Only tok-a's owner has a Braiins miner with us
      workers: { activeWorkers: 4, inactiveWorkers: 3, totalWorkers: 7 },
      // Hashrate counts both customers
      hashrate_5m: 4,
      hashrate_24h: 6,
      uptime_24h: 0,
      power,
    });
    expect(data.combined).toEqual({
      workers: { activeWorkers: 6, inactiveWorkers: 4, totalWorkers: 10 },
      hashrate_5m: 8,
      hashrate_24h: 11,
      uptime_24h: 50,
      power,
    });
    expect(data.financial).toEqual({
      totalCustomerBalance: 900,
      monthlyRevenue: 250,
      selfMiningRevenueBtc: 2, // Luxor 0.5 + Braiins 1.5
      selfMiningRevenueUsd: 200,
      selfMiningHostingCost: 1000,
      selfMiningProfitUsd: -800,
      // Luxor mined 10, Braiins 3
      customerMinedRevenue: { total: 11, luxor: 9.5, braiins: 1.5 },
    });
    expect(data.balances.totalPositiveBalance).toBe(70);
    expect(data.finance).toEqual({
      hostingRevenue: 100,
      hostingCost: 40,
      hostingProfit: 60,
      hardwareRevenue: 80,
      hardwareRevenuePending: 15,
      hardwareCost: 50,
      securityDeposit: 25,
      hardwareProfit: 30,
    });
  });
});

describe("only the caller's card groups are computed", () => {
  const external = () => ({
    subaccounts: luxor.request.mock.calls.length,
    workers: luxor.getWorkers.mock.calls.length,
    summary: luxor.getSummary.mock.calls.length,
    revenue: luxor.getRevenue.mock.calls.length,
    braiins: braiinsProfile.mock.calls.length,
    price: price.mock.calls.length,
  });
  const none = {
    subaccounts: 0,
    workers: 0,
    summary: 0,
    revenue: 0,
    braiins: 0,
    price: 0,
  };

  it("operations: no revenue or price", async () => {
    await get(group("operations"));

    expect(external()).toEqual({
      ...none,
      subaccounts: 1,
      workers: 1,
      summary: 1,
      braiins: 2,
    });
    expect(db.user.count).not.toHaveBeenCalled();
    expect(db.costPayment.aggregate).not.toHaveBeenCalled();
    expect(totals.hostingRevenue).not.toHaveBeenCalled();
  });

  it("customers: workers only, no summary, Braiins or price", async () => {
    const { data } = await get(group("customers"));

    expect(external()).toEqual({ ...none, subaccounts: 1, workers: 1 });
    expect(db.miner.count).not.toHaveBeenCalled();
    expect(db.space.count).not.toHaveBeenCalled();
    expect(data.customers).toEqual({ total: 8, active: 5, inactive: 3 });
    expect(data.luxor.poolAccounts.total).toBe(2);
    expect(data).not.toHaveProperty("miners");
  });

  it("mining: revenue, Braiins and price, but no workers or summary", async () => {
    const { data } = await get(group("mining"));

    expect(external()).toEqual({
      ...none,
      subaccounts: 1,
      revenue: 2,
      braiins: 2,
      price: 1,
    });
    expect(data.financial.customerMinedRevenue.total).toBe(11);
    expect(data).not.toHaveProperty("miners");
  });

  it.each(["balances", "finance"])("%s: no pool is contacted", async (name) => {
    const { status, data } = await get(group(name));

    expect(status).toBe(200);
    expect(external()).toEqual(none);
    expect(createLuxorClient).not.toHaveBeenCalled();
    expect(db.poolAuth.findMany).not.toHaveBeenCalled();
    expect(data.warnings).toEqual([]);
  });

  it("sends only the single card the caller holds", async () => {
    const { data } = await get(["dashboard_operations.spaces"]);

    expect(data).toEqual({ warnings: [], spaces: { free: 3, used: 9 } });
  });
});

describe("requests run together and are not repeated", () => {
  it("starts independent work without waiting for Luxor's list", async () => {
    let release!: (value: unknown) => void;
    luxor.request.mockReturnValue(new Promise((r) => (release = r)));

    const pending = get();

    // None of these depend on the subaccount list, which is still pending
    await vi.waitFor(() => {
      expect(braiinsProfile).toHaveBeenCalled();
      expect(price).toHaveBeenCalled();
      expect(db.space.count).toHaveBeenCalled();
      expect(totals.hostingRevenue).toHaveBeenCalled();
    });
    expect(luxor.getWorkers).not.toHaveBeenCalled();

    release({ subaccounts: [{ name: "alpha" }] });
    expect((await pending).status).toBe(200);
  });

  it("requests workers, summary and revenue side by side", async () => {
    let release!: (value: unknown) => void;
    luxor.getWorkers.mockReturnValue(new Promise((r) => (release = r)));

    const pending = get();

    await vi.waitFor(() => {
      expect(luxor.getSummary).toHaveBeenCalled();
      expect(luxor.getRevenue).toHaveBeenCalled();
    });
    release({ workers: [] });
    await pending;
  });

  it("asks Luxor for workers once, for both the miners and pool cards", async () => {
    await get();

    expect(luxor.getWorkers).toHaveBeenCalledTimes(1);
    expect(luxor.getWorkers).toHaveBeenCalledWith("BTC", {
      subaccount_names: "alpha,beta",
      page_number: 1,
      page_size: 1000,
    });
  });

  it("asks for each Braiins token once, however many cards need it", async () => {
    // tok-b is used by the pool cards and by self-mining
    await get();

    expect(callsFor("tok-a")).toBe(1);
    expect(callsFor("tok-b")).toBe(1);
  });

  it("does not keep profiles between requests", async () => {
    await get();
    await get();

    expect(callsFor("tok-a")).toBe(2);
  });

  it("requests at most five Braiins profiles at a time, and all of them", async () => {
    world.braiins = Array.from({ length: 23 }, (_, i) => ({
      authKey: `tok-${i}`,
      miners: 1,
    }));
    world.selfBraiinsKeys = [];
    let running = 0;
    let peak = 0;
    braiinsProfile.mockImplementation(async (token: string) => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setTimeout(r, token.endsWith("3") ? 15 : 2));
      running--;
      // Failures must hand their slot on too
      if (token.endsWith("7")) throw new Error("429");
      return btc({ ok_workers: 1 });
    });

    const { data } = await get();

    expect(peak).toBe(5);
    expect(braiinsProfile).toHaveBeenCalledTimes(23);
    expect(data.braiins.workers.activeWorkers).toBe(21); // tok-7 and tok-17 failed
  });
});

describe("Luxor subaccounts", () => {
  const namesAsked = () => luxor.getWorkers.mock.calls[0][1].subaccount_names;

  it("reads every page of Luxor's list", async () => {
    luxor.request
      .mockResolvedValueOnce({
        subaccounts: [{ name: "alpha" }],
        pagination: { next_page_url: "next" },
      })
      .mockResolvedValueOnce({ subaccounts: [{ name: "beta" }] });

    await get();

    expect(luxor.request.mock.calls).toEqual([
      ["/pool/subaccounts", { page_number: 1, page_size: 100 }],
      ["/pool/subaccounts", { page_number: 2, page_size: 100 }],
    ]);
    expect(namesAsked()).toBe("alpha,beta");
  });

  it("drops names Luxor no longer lists, and repeated ones", async () => {
    world.luxorNames = ["alpha", "alpha", "renamed", "beta"];

    const { data } = await get();

    expect(namesAsked()).toBe("alpha,beta");
    expect(data.luxor.poolAccounts.total).toBe(2);
  });

  it("uses the database names when Luxor's list fails", async () => {
    world.luxorNames = ["alpha", "renamed"];
    luxor.request.mockImplementation(down);

    const { data } = await get();

    expect(namesAsked()).toBe("alpha,renamed");
    expect(data.warnings).toEqual([]);
  });

  it("uses the database names when a later page fails", async () => {
    luxor.request
      .mockResolvedValueOnce({
        subaccounts: [{ name: "alpha" }],
        pagination: { next_page_url: "next" },
      })
      .mockImplementationOnce(down);

    await get();

    expect(namesAsked()).toBe("alpha,beta");
  });

  it.each([
    ["none are in the database", () => (world.luxorNames = [])],
    ["none are still in Luxor", () => (world.luxorNames = ["renamed"])],
  ])("warns and shows zeros when %s", async (_label, arrange) => {
    arrange();

    const { data } = await get();

    expect(data.warnings).toEqual([
      "No Luxor subaccounts configured for any users",
    ]);
    expect(luxor.getWorkers).not.toHaveBeenCalled();
    expect(luxor.getSummary).not.toHaveBeenCalled();
    expect(data.luxor.workers.totalWorkers).toBe(0);
    expect(data.luxor.poolAccounts.total).toBe(0);
    expect(data.miners.poolBreakdown.luxor).toEqual({
      active: 0,
      inactive: 0,
      actionRequired: 10,
      dbCount: 10,
    });
    expect(data.financial.customerMinedRevenue.luxor).toBe(0);
  });

  it("does not ask Luxor for its list with no names in the database", async () => {
    world.luxorNames = [];

    await get();

    expect(luxor.request).not.toHaveBeenCalled();
  });

  it("carries on with no names when the database query for them fails", async () => {
    const findMany = db.poolAuth.findMany.getMockImplementation()!;
    db.poolAuth.findMany.mockImplementation((args) =>
      args.where.pool?.name === "Luxor" && !args.where.user.segment
        ? down()
        : findMany(args),
    );

    const { status, data } = await get();

    expect(status).toBe(200);
    expect(data.warnings).toContain(
      "No Luxor subaccounts configured for any users",
    );
    expect(data.braiins).toBeDefined();
  });
});

describe("Luxor failures", () => {
  it("workers down: zero workers, other Luxor figures stay", async () => {
    luxor.getWorkers.mockImplementation(down);

    const { status, data } = await get();

    expect(status).toBe(200);
    expect(data.luxor.workers.totalWorkers).toBe(0);
    expect(data.luxor.poolAccounts).toEqual({
      total: 0,
      active: 0,
      inactive: 0,
    });
    expect(data.miners.poolBreakdown.luxor.actionRequired).toBe(10);
    expect(data.luxor.hashrate_5m).toBe(4);
  });

  it("summary down: zero hashrate and uptime", async () => {
    luxor.getSummary.mockImplementation(down);

    const { data } = await get();

    expect(data.luxor).toMatchObject({
      hashrate_5m: 0,
      hashrate_24h: 0,
      uptime_24h: 0,
    });
    expect(data.luxor.workers.totalWorkers).toBe(3);
  });

  it("revenue down: counts Luxor revenue as zero, never negative", async () => {
    luxor.getRevenue.mockImplementation(down);

    const { data } = await get();

    expect(data.financial.selfMiningRevenueBtc).toBe(1.5);
    expect(data.financial.customerMinedRevenue).toEqual({
      total: 1.5,
      luxor: 0,
      braiins: 1.5,
    });
  });

  it("no API key: still answers with the database figures", async () => {
    createLuxorClient.mockImplementation(() => {
      throw new Error("LUXOR_API_KEY environment variable is not set");
    });

    const { status, data } = await get();

    expect(status).toBe(200);
    expect(data.spaces).toEqual({ free: 3, used: 9 });
    expect(data.luxor.workers.totalWorkers).toBe(0);
    expect(data.braiins.workers.totalWorkers).toBe(7);
  });

  it("treats missing summary values as zero", async () => {
    luxor.getSummary.mockResolvedValue({ hashrate_5m: "n/a" });

    const { data } = await get();

    expect(data.luxor).toMatchObject({
      hashrate_5m: 0,
      hashrate_24h: 0,
      uptime_24h: 0,
    });
  });

  it("counts a miner that moved between one owner's subaccounts once", async () => {
    db.poolAuth.findMany.mockImplementation(
      ((original) => async (args) =>
        args.where.authKey
          ? [
              { authKey: "alpha", userId: "one-owner" },
              { authKey: "beta", userId: "one-owner" },
            ]
          : original(args))(db.poolAuth.findMany.getMockImplementation()!),
    );
    luxor.getWorkers.mockResolvedValue({
      workers: [
        worker("m1", "beta", "INACTIVE"),
        worker("m1", "alpha", "ACTIVE"),
      ],
    });

    const { data } = await get();

    expect(data.luxor.workers).toEqual({
      activeWorkers: 1,
      inactiveWorkers: 0,
      totalWorkers: 1,
    });
  });

  it("asks for revenue from 2025-01-01 up to yesterday", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 1, 12)); // 1 March: yesterday is in February

    await get();

    expect(luxor.getRevenue).toHaveBeenCalledWith("BTC", {
      subaccount_names: "alpha,beta",
      start_date: "2025-01-01",
      end_date: "2026-02-28",
    });
  });
});

describe("Braiins", () => {
  const luxorOnly = { total: 9.5, luxor: 9.5 };

  it("leaves out a customer whose profile fails", async () => {
    braiinsProfile.mockImplementation(async (token: string) => {
      if (token === "tok-b") throw new Error("401");
      return btc();
    });

    const { data } = await get();

    expect(data.braiins.hashrate_5m).toBe(2);
    expect(data.financial.selfMiningRevenueBtc).toBe(0.5); // Luxor only
  });

  it.each([
    ["every profile fails", () => braiinsProfile.mockImplementation(down)],
    [
      "profiles carry no BTC data",
      () => braiinsProfile.mockResolvedValue({ username: "x" }),
    ],
    ["there are no tokens", () => (world.braiins = [])],
  ])("sends no Braiins or combined cards when %s", async (_label, arrange) => {
    arrange();
    world.selfBraiinsKeys = [];

    const { status, data } = await get();

    expect(status).toBe(200);
    expect(data).not.toHaveProperty("braiins");
    expect(data).not.toHaveProperty("combined");
    // With no Braiins data, its figures fall back to Luxor's
    expect(data.financial.customerMinedRevenue).toMatchObject(luxorOnly);
    expect(data.financial.customerMinedRevenue.braiins).toBe(10);
  });

  it("keeps revenue for customers with no Braiins miner left with us", async () => {
    world.braiins = [{ authKey: "tok-a", miners: 0 }];
    world.selfBraiinsKeys = [];

    const { data } = await get();

    expect(data.braiins.workers.totalWorkers).toBe(0);
    expect(data.financial.customerMinedRevenue.braiins).toBe(1.5);
    expect(data.miners.poolBreakdown.braiins).toEqual({
      active: 0,
      inactive: 0,
      actionRequired: 6,
      dbCount: 6,
    });
  });

  it("has no Braiins miners card when the pool is not set up", async () => {
    world.braiinsPoolExists = false;

    const { data } = await get();

    expect(data.miners.poolBreakdown).not.toHaveProperty("braiins");
    expect(data.miners.active).toBe(2);
  });

  it("warns, and keeps the rest, when the token query fails", async () => {
    const findMany = db.poolAuth.findMany.getMockImplementation()!;
    db.poolAuth.findMany.mockImplementation((args) =>
      args.where.pool?.name === "Braiins" && !args.where.user
        ? down()
        : findMany(args),
    );

    const { status, data } = await get();

    expect(status).toBe(200);
    expect(data.warnings).toEqual(["Failed to fetch Braiins statistics"]);
    expect(data).not.toHaveProperty("braiins");
    expect(data.miners.poolBreakdown).not.toHaveProperty("braiins");
    expect(data.miners.poolBreakdown.luxor.active).toBe(2);
  });

  it("treats missing or unreadable profile numbers as zero", async () => {
    braiinsProfile.mockResolvedValue({ btc: { all_time_reward: "n/a" } });

    const { data } = await get();

    expect(data.braiins).toMatchObject({
      workers: { activeWorkers: 0, inactiveWorkers: 0, totalWorkers: 0 },
      hashrate_5m: 0,
      hashrate_24h: 0,
    });
    expect(data.financial.customerMinedRevenue.braiins).toBe(0);
  });
});

describe("self-mining", () => {
  const priceWarning =
    "Failed to fetch live BTC price - Self Mining Revenue (USD) and Profit may be inaccurate";

  it.each([
    ["the price service fails", () => price.mockImplementation(down)],
    ["the price is zero", () => price.mockResolvedValue({ price: 0 })],
    [
      "the price is not a number",
      () => price.mockResolvedValue({ price: NaN }),
    ],
  ])("warns when %s", async (_label, arrange) => {
    arrange();

    const { data } = await get();

    expect(data.warnings).toEqual([priceWarning]);
    expect(data.financial.selfMiningRevenueBtc).toBe(2);
    expect(data.financial.selfMiningRevenueUsd).toBe(0);
    expect(data.financial.selfMiningProfitUsd).toBe(-1000);
  });

  it("warns and shows zeros when the hosting cost query fails", async () => {
    db.invoice.aggregate.mockImplementation(down);

    const { status, data } = await get();

    expect(status).toBe(200);
    expect(data.warnings).toEqual(["Failed to compute self-mining statistics"]);
    expect(data.financial).toMatchObject({
      selfMiningRevenueBtc: 0,
      selfMiningHostingCost: 0,
      // Nothing is subtracted as self-mined
      customerMinedRevenue: { total: 13, luxor: 10, braiins: 3 },
    });
  });

  it("does not ask Luxor for revenue with no self-mining subaccounts", async () => {
    world.selfLuxorNames = [];
    db.invoice.aggregate.mockResolvedValue({ _sum: { totalAmount: null } });

    const { data } = await get();

    expect(luxor.getRevenue).toHaveBeenCalledTimes(1);
    expect(data.financial.selfMiningRevenueBtc).toBe(1.5);
    expect(data.financial.selfMiningHostingCost).toBe(0);
  });

  it("never shows customer revenue below zero", async () => {
    luxor.getRevenue.mockImplementation(async (_c, params) =>
      params.subaccount_names === "self" ? revenueDays(99) : revenueDays(1),
    );

    const { data } = await get();

    expect(data.financial.customerMinedRevenue).toMatchObject({
      total: 0,
      luxor: 0,
    });
  });

  it("lists warnings in the same order as the page always has", async () => {
    world.luxorNames = [];
    price.mockImplementation(down);
    const findMany = db.poolAuth.findMany.getMockImplementation()!;
    db.poolAuth.findMany.mockImplementation((args) =>
      args.where.pool?.name === "Braiins" && !args.where.user
        ? down()
        : findMany(args),
    );

    const { data } = await get();

    expect(data.warnings).toEqual([
      "No Luxor subaccounts configured for any users",
      priceWarning,
      "Failed to fetch Braiins statistics",
    ]);
  });
});

describe("database figures", () => {
  it("counts billed customers, without test or deleted accounts", async () => {
    await get(group("customers"));

    const where = {
      role: { in: ["CLIENT", "GUILDMASTER"] },
      isDeleted: false,
      poolAuths: { none: { authKey: { contains: "_test" } } },
    };
    expect(db.user.count).toHaveBeenCalledWith({ where });
    expect(db.user.count).toHaveBeenCalledWith({
      where: { ...where, miners: { some: { status: "AUTO" } } },
    });
  });

  it("shows zeros when there are no payments", async () => {
    db.costPayment.aggregate.mockResolvedValue({ _sum: { amount: null } });

    const { data } = await get(group("balances"));

    expect(data.financial).toEqual({
      totalCustomerBalance: 0,
      monthlyRevenue: 0,
    });
  });

  it("shows no profit, not a loss, before there is any revenue", async () => {
    totals.hostingRevenue.mockResolvedValue(0);
    totals.hardwareRevenue.mockResolvedValue(0);

    const { data } = await get(group("finance"));

    expect(data.finance.hostingProfit).toBe(0);
    expect(data.finance.hardwareProfit).toBe(0);
  });

  it("counts used power as zero when that one query fails", async () => {
    const count = db.miner.count.getMockImplementation()!;
    db.miner.count.mockImplementation((args) =>
      args.where.pool ? count(args) : down(),
    );

    const { status, data } = await get();

    expect(status).toBe(200);
    expect(data.luxor.power).toEqual({
      totalPower: 426,
      usedPower: 0,
      availablePower: 426,
    });
  });

  it("hides a pool's miners card when its miner count fails", async () => {
    const count = db.miner.count.getMockImplementation()!;
    db.miner.count.mockImplementation((args) =>
      args.where.pool?.name === "Luxor" ? down() : count(args),
    );

    const { data } = await get();

    expect(data.miners.poolBreakdown).not.toHaveProperty("luxor");
    expect(data.miners.active).toBe(4);
  });

  it.each([
    ["spaces", () => db.space.count.mockImplementation(down)],
    ["customers", () => db.user.count.mockImplementation(down)],
    ["balances", () => db.costPayment.aggregate.mockImplementation(down)],
    [
      "balance totals",
      () => totals.customerBalanceTotals.mockImplementation(down),
    ],
    ["finance", () => totals.hardwareCost.mockImplementation(down)],
  ])("answers 500 when the %s query fails", async (_label, arrange) => {
    arrange();

    const { status, body } = await get();

    expect(status).toBe(500);
    expect(body).toEqual({
      error: "Failed to fetch dashboard statistics",
      details: "down",
    });
  });

  it("answers 500 without stray rejections when everything is down", async () => {
    for (const model of Object.values(db)) {
      for (const query of Object.values(model)) query.mockImplementation(down);
    }
    for (const query of Object.values(totals)) query.mockImplementation(down);
    luxor.getWorkers.mockImplementation(down);
    braiinsProfile.mockImplementation(down);

    const { status } = await get();
    // Let any unhandled rejection surface, which fails the run
    await new Promise((r) => setTimeout(r, 10));

    expect(status).toBe(500);
  });
});
