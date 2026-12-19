import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const findMany = vi.hoisted(() => vi.fn());
const getUserBinanceSubaccount = vi.hoisted(() => vi.fn());
const reconcileInvoiceDeposit = vi.hoisted(() => vi.fn());
const sendCronFailureEmail = vi.hoisted(() => vi.fn());
const count = vi.hoisted(() => vi.fn());
const disableReconcileSchedule = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: { invoice: { findMany, count } } }));
vi.mock("@/lib/binanceReconcileSchedule", () => ({
  disableReconcileSchedule,
}));
vi.mock("@/lib/binanceSubaccounts", () => ({ getUserBinanceSubaccount }));
vi.mock("@/lib/binanceDepositReconcile", () => ({
  ALLOWED_COINS: ["USDT", "USDC"],
  ALLOWED_NETWORKS: ["ETH", "TRX"],
  reconcileInvoiceDeposit,
}));
vi.mock("@/lib/services/cronRetry", () => ({
  waitForDatabase: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/email", () => ({ sendCronFailureEmail }));

import { GET } from "@/app/api/cron_binance_deposit_reconcile/route";

const req = (auth?: string) =>
  new NextRequest("http://localhost/api/cron_binance_deposit_reconcile", {
    headers: auth ? { authorization: auth } : {},
  });

const none = { paid: false, processing: false, deposits: [] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  process.env.CRON_SECRET = "s3cret";
});

describe("cron_binance_deposit_reconcile", () => {
  it("rejects requests without the CRON_SECRET", async () => {
    const res = await GET(req("Bearer wrong"));
    expect(res.status).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("only selects unpaid invoices with a recent checkout, oldest first", async () => {
    findMany.mockResolvedValue([]);
    await GET(req("Bearer s3cret"));
    const arg = findMany.mock.calls[0][0];
    expect(arg.where.status.in).toEqual(["ISSUED", "OVERDUE"]);
    expect(arg.where.binanceCheckoutStartedAt.gte).toBeInstanceOf(Date);
    expect(arg.orderBy).toEqual({ binanceCheckoutStartedAt: "asc" });
  });

  it("counts paid invoices and stops checking networks once settled", async () => {
    findMany.mockResolvedValue([{ id: "inv1", userId: "u1" }]);
    getUserBinanceSubaccount.mockResolvedValue({ id: "sub1" });
    reconcileInvoiceDeposit
      .mockResolvedValueOnce(none) // USDT / ETH
      .mockResolvedValueOnce({ ...none, paid: true }); // USDT / TRX
    const res = await GET(req("Bearer s3cret"));
    expect(await res.json()).toEqual({
      success: true,
      checked: 1,
      paid: 1,
      processing: 0,
      failed: 0,
    });
    expect(reconcileInvoiceDeposit).toHaveBeenCalledTimes(2);
  });

  it("skips coins with no sub-account", async () => {
    findMany.mockResolvedValue([{ id: "inv1", userId: "u1" }]);
    getUserBinanceSubaccount.mockResolvedValue(null);
    const res = await GET(req("Bearer s3cret"));
    expect((await res.json()).checked).toBe(1);
    expect(reconcileInvoiceDeposit).not.toHaveBeenCalled();
  });

  it("keeps going when one invoice check fails", async () => {
    findMany.mockResolvedValue([
      { id: "inv1", userId: "u1" },
      { id: "inv2", userId: "u2" },
    ]);
    getUserBinanceSubaccount.mockResolvedValue({ id: "sub" });
    reconcileInvoiceDeposit.mockImplementation(async (invoice) => {
      if (invoice.id === "inv1") throw new Error("binance down");
      return { ...none, processing: true };
    });
    const res = await GET(req("Bearer s3cret"));
    const body = await res.json();
    expect(body.failed).toBe(4); // inv1: 2 coins x 2 networks
    expect(body.processing).toBe(1);
    expect(body.success).toBe(true);
  });

  it("disables the schedule once nothing is left unsettled", async () => {
    findMany.mockResolvedValue([]);
    count.mockResolvedValue(0);
    await GET(req("Bearer s3cret"));
    expect(disableReconcileSchedule).toHaveBeenCalledTimes(1);
  });

  it("leaves the schedule alone while checkouts are unsettled", async () => {
    findMany.mockResolvedValue([]);
    count.mockResolvedValue(1);
    await GET(req("Bearer s3cret"));
    expect(disableReconcileSchedule).not.toHaveBeenCalled();
  });

  it("emails and returns 500 on a fatal failure", async () => {
    findMany.mockRejectedValue(new Error("db down"));
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(500);
    expect(sendCronFailureEmail).toHaveBeenCalledWith(
      "cron_binance_deposit_reconcile",
      "db down",
      "admin",
    );
  });
});
