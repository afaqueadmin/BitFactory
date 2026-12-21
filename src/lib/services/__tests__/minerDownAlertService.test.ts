import { describe, it, expect, vi, beforeEach } from "vitest";

const poolSubaccountFindManyMock = vi.fn();
const minerFindManyMock = vi.fn();
const minerLiveStatusUpsertMock = vi.fn();
const transactionMock = vi.fn(async (arg: unknown) =>
  Array.isArray(arg) ? Promise.all(arg) : (arg as () => unknown)(),
);

vi.mock("@/lib/prisma", () => ({
  prisma: {
    poolSubaccount: {
      findMany: (...args: unknown[]) => poolSubaccountFindManyMock(...args),
    },
    miner: {
      findMany: (...args: unknown[]) => minerFindManyMock(...args),
    },
    minerLiveStatus: {
      upsert: (...args: unknown[]) => minerLiveStatusUpsertMock(...args),
    },
    $transaction: (arg: unknown) => transactionMock(arg),
  },
}));

const luxorGetWorkersMock = vi.fn();
vi.mock("@/lib/luxor", () => ({
  createLuxorClient: () => ({ getWorkers: luxorGetWorkersMock }),
  LuxorError: class LuxorError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number) {
      super(message);
      this.statusCode = statusCode;
    }
  },
}));

const braiinsGetWorkersMock = vi.fn();
vi.mock("@/lib/braiins", () => ({
  createBraiinsClient: () => ({ getWorkers: braiinsGetWorkersMock }),
  BraiinsError: class BraiinsError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number) {
      super(message);
      this.statusCode = statusCode;
    }
  },
}));

// sleep stubbed to keep tests fast; withRetry/EXCLUDED_SUBACCOUNTS/
// SUBACCOUNT_SPACING_MS are real - they're pure and don't touch the DB.
vi.mock("@/lib/services/cronRetry", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/services/cronRetry")
  >("@/lib/services/cronRetry");
  return { ...actual, sleep: () => Promise.resolve() };
});

// vi.mock calls above are hoisted above this import by Vitest.
import { checkMinerDownStatus } from "@/lib/services/minerDownAlertService";

const NOW = new Date("2026-12-21T12:00:00.000Z");

function luxorWorker(
  name: string,
  status: "ACTIVE" | "INACTIVE",
  lastShareTime = "2026-12-21T11:59:00.000Z",
) {
  return {
    currency_type: "BTC",
    id: `w-${name}`,
    subaccount_name: "sub-1",
    name,
    firmware: "stock",
    hashrate: 0,
    efficiency: 0,
    stale_shares: 0,
    rejected_shares: 0,
    last_share_time: lastShareTime,
    status,
  };
}

const LUXOR_SUBACCOUNT = {
  id: "sub-1",
  subaccountName: "guild-01",
  pool: { name: "Luxor" },
  poolAuth: { id: "auth-1", authKey: "guild-01", userId: "user-1" },
};

const BRAIINS_SUBACCOUNT = {
  id: "sub-2",
  subaccountName: "braiins-user",
  pool: { name: "Braiins" },
  poolAuth: { id: "auth-2", authKey: "token-abc", userId: "user-2" },
};

const LUXOR_MINER = {
  id: "miner-a",
  name: "WorkerA",
  userId: "user-1",
  user: { name: "Alice", companyName: null },
  pool: { name: "Luxor" },
  liveStatus: null as { lastStatus: string } | null,
};

const BRAIINS_MINER = {
  id: "miner-b",
  name: "WorkerB",
  userId: "user-2",
  user: { name: null, companyName: "Acme Co" },
  pool: { name: "Braiins" },
  liveStatus: null as { lastStatus: string } | null,
};

beforeEach(() => {
  poolSubaccountFindManyMock.mockReset();
  minerFindManyMock.mockReset();
  minerLiveStatusUpsertMock.mockReset();
  transactionMock.mockClear();
  luxorGetWorkersMock.mockReset();
  braiinsGetWorkersMock.mockReset();

  minerLiveStatusUpsertMock.mockResolvedValue({});
  poolSubaccountFindManyMock.mockResolvedValue([]);
  minerFindManyMock.mockResolvedValue([]);
  luxorGetWorkersMock.mockResolvedValue({
    workers: [],
    pagination: { next_page_url: null },
  });
  braiinsGetWorkersMock.mockResolvedValue([]);
});

describe("checkMinerDownStatus", () => {
  it("returns nothing and skips all DB work when there are no AUTO miners", async () => {
    minerFindManyMock.mockResolvedValue([]);

    const result = await checkMinerDownStatus(NOW);

    expect(result).toEqual({ checkedMiners: 0, newlyDown: [], recovered: [] });
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("fires a down alert the first time a Luxor miner is seen offline (no debounce)", async () => {
    poolSubaccountFindManyMock.mockResolvedValue([LUXOR_SUBACCOUNT]);
    minerFindManyMock.mockResolvedValue([LUXOR_MINER]);
    luxorGetWorkersMock.mockResolvedValue({
      workers: [luxorWorker("WorkerA", "INACTIVE")],
      pagination: { next_page_url: null },
    });

    const result = await checkMinerDownStatus(NOW);

    expect(result.newlyDown).toEqual([
      {
        minerId: "miner-a",
        minerName: "WorkerA",
        customerName: "Alice",
        pool: "Luxor",
        downSince: NOW,
      },
    ]);
    expect(result.recovered).toEqual([]);
    expect(minerLiveStatusUpsertMock).toHaveBeenCalledTimes(1);
    expect(minerLiveStatusUpsertMock.mock.calls[0][0]).toMatchObject({
      where: { minerId: "miner-a" },
      create: { minerId: "miner-a", pool: "Luxor", lastStatus: "DOWN" },
    });
  });

  it("does not re-alert a miner that is still down on the next run", async () => {
    poolSubaccountFindManyMock.mockResolvedValue([LUXOR_SUBACCOUNT]);
    minerFindManyMock.mockResolvedValue([
      { ...LUXOR_MINER, liveStatus: { lastStatus: "DOWN" } },
    ]);
    luxorGetWorkersMock.mockResolvedValue({
      workers: [luxorWorker("WorkerA", "INACTIVE")],
      pagination: { next_page_url: null },
    });

    const result = await checkMinerDownStatus(NOW);

    expect(result.newlyDown).toEqual([]);
    expect(result.recovered).toEqual([]);
    expect(minerLiveStatusUpsertMock).not.toHaveBeenCalled();
  });

  it("fires a recovered alert when a down miner comes back online", async () => {
    poolSubaccountFindManyMock.mockResolvedValue([LUXOR_SUBACCOUNT]);
    minerFindManyMock.mockResolvedValue([
      { ...LUXOR_MINER, liveStatus: { lastStatus: "DOWN" } },
    ]);
    luxorGetWorkersMock.mockResolvedValue({
      workers: [luxorWorker("WorkerA", "ACTIVE")],
      pagination: { next_page_url: null },
    });

    const result = await checkMinerDownStatus(NOW);

    expect(result.recovered).toEqual([
      {
        minerId: "miner-a",
        minerName: "WorkerA",
        customerName: "Alice",
        pool: "Luxor",
        resolvedAt: NOW,
      },
    ]);
    expect(minerLiveStatusUpsertMock.mock.calls[0][0]).toMatchObject({
      where: { minerId: "miner-a" },
      create: {
        minerId: "miner-a",
        pool: "Luxor",
        lastStatus: "UP",
        downSince: null,
      },
    });
  });

  it("does nothing for a miner that is still up", async () => {
    poolSubaccountFindManyMock.mockResolvedValue([LUXOR_SUBACCOUNT]);
    minerFindManyMock.mockResolvedValue([
      { ...LUXOR_MINER, liveStatus: { lastStatus: "UP" } },
    ]);
    luxorGetWorkersMock.mockResolvedValue({
      workers: [luxorWorker("WorkerA", "ACTIVE")],
      pagination: { next_page_url: null },
    });

    const result = await checkMinerDownStatus(NOW);

    expect(result.newlyDown).toEqual([]);
    expect(result.recovered).toEqual([]);
    expect(minerLiveStatusUpsertMock).not.toHaveBeenCalled();
  });

  it("skips a miner with no live data this run instead of reporting it down", async () => {
    poolSubaccountFindManyMock.mockResolvedValue([LUXOR_SUBACCOUNT]);
    minerFindManyMock.mockResolvedValue([LUXOR_MINER]);
    luxorGetWorkersMock.mockResolvedValue({
      workers: [], // worker not in the list at all this run
      pagination: { next_page_url: null },
    });

    const result = await checkMinerDownStatus(NOW);

    expect(result.newlyDown).toEqual([]);
    expect(result.recovered).toEqual([]);
    expect(minerLiveStatusUpsertMock).not.toHaveBeenCalled();
  });

  it("skips a miner whose owner's Luxor fetch errored this run, rather than reporting it down", async () => {
    poolSubaccountFindManyMock.mockResolvedValue([LUXOR_SUBACCOUNT]);
    minerFindManyMock.mockResolvedValue([LUXOR_MINER]);
    luxorGetWorkersMock.mockRejectedValue(new Error("network error"));

    const result = await checkMinerDownStatus(NOW);

    expect(result.newlyDown).toEqual([]);
    expect(minerLiveStatusUpsertMock).not.toHaveBeenCalled();
  });

  it("retries a non-429 Luxor fetch failure instead of skipping the miner immediately", async () => {
    poolSubaccountFindManyMock.mockResolvedValue([LUXOR_SUBACCOUNT]);
    minerFindManyMock.mockResolvedValue([LUXOR_MINER]);
    luxorGetWorkersMock
      .mockRejectedValueOnce(new Error("ETIMEDOUT"))
      .mockResolvedValueOnce({
        workers: [luxorWorker("WorkerA", "INACTIVE")],
        pagination: { next_page_url: null },
      });

    const result = await checkMinerDownStatus(NOW);

    expect(luxorGetWorkersMock).toHaveBeenCalledTimes(2);
    expect(result.newlyDown).toEqual([
      {
        minerId: "miner-a",
        minerName: "WorkerA",
        customerName: "Alice",
        pool: "Luxor",
        downSince: NOW,
      },
    ]);
  });

  it("treats Braiins state off as down and state ok as up", async () => {
    poolSubaccountFindManyMock.mockResolvedValue([BRAIINS_SUBACCOUNT]);
    minerFindManyMock.mockResolvedValue([BRAIINS_MINER]);
    braiinsGetWorkersMock.mockResolvedValue([
      { name: "WorkerB", state: "off" },
    ]);

    const result = await checkMinerDownStatus(NOW);

    expect(result.newlyDown).toEqual([
      {
        minerId: "miner-b",
        minerName: "WorkerB",
        customerName: "Acme Co",
        pool: "Braiins",
        downSince: NOW,
      },
    ]);
  });

  it("treats Braiins state low as up, not down", async () => {
    poolSubaccountFindManyMock.mockResolvedValue([BRAIINS_SUBACCOUNT]);
    minerFindManyMock.mockResolvedValue([
      { ...BRAIINS_MINER, liveStatus: { lastStatus: "DOWN" } },
    ]);
    braiinsGetWorkersMock.mockResolvedValue([
      { name: "WorkerB", state: "low" },
    ]);

    const result = await checkMinerDownStatus(NOW);

    expect(result.recovered).toHaveLength(1);
  });

  it("merges a Luxor miner's live status across the owner's several subaccounts", async () => {
    const SUBACCOUNT_2 = {
      ...LUXOR_SUBACCOUNT,
      id: "sub-3",
      subaccountName: "guild-02",
      poolAuth: { id: "auth-3", authKey: "guild-02", userId: "user-1" },
    };
    poolSubaccountFindManyMock.mockResolvedValue([
      LUXOR_SUBACCOUNT,
      SUBACCOUNT_2,
    ]);
    minerFindManyMock.mockResolvedValue([LUXOR_MINER]);
    luxorGetWorkersMock
      .mockResolvedValueOnce({
        // stale entry left behind in the old subaccount after the miner moved
        workers: [
          luxorWorker("WorkerA", "INACTIVE", "2026-12-20T00:00:00.000Z"),
        ],
        pagination: { next_page_url: null },
      })
      .mockResolvedValueOnce({
        workers: [luxorWorker("WorkerA", "ACTIVE", "2026-12-21T11:59:00.000Z")],
        pagination: { next_page_url: null },
      });

    const result = await checkMinerDownStatus(NOW);

    // ACTIVE in the new subaccount wins over the stale INACTIVE twin - no
    // false "down" alert from the leftover entry.
    expect(result.newlyDown).toEqual([]);
  });

  it("ignores a miner with no pool assigned", async () => {
    minerFindManyMock.mockResolvedValue([{ ...LUXOR_MINER, pool: null }]);

    const result = await checkMinerDownStatus(NOW);

    expect(result.newlyDown).toEqual([]);
    expect(result.recovered).toEqual([]);
  });
});
