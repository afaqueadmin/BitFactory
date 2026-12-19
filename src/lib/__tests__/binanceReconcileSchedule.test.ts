import { beforeEach, describe, expect, it, vi } from "vitest";

const enable = vi.hoisted(() => vi.fn());
const disable = vi.hoisted(() => vi.fn());
vi.mock("@vercel/schedules", () => ({
  Schedules: { enable, disable },
  SchedulesApiError: class extends Error {
    constructor(public code: string) {
      super(code);
    }
  },
}));

import { SchedulesApiError } from "@vercel/schedules";
import {
  disableReconcileSchedule,
  enableReconcileSchedule,
} from "@/lib/binanceReconcileSchedule";

const logError = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(logError);
  vi.useFakeTimers({ now: new Date("2026-11-21T12:00:00Z") });
});

describe("binanceReconcileSchedule", () => {
  it("enables the schedule for 30 minutes", async () => {
    await enableReconcileSchedule();
    expect(enable).toHaveBeenCalledWith({
      name: "binance-deposit-reconcile",
      until: Date.now() + 30 * 60 * 1000,
    });
  });

  it("ignores a schedule that is already on with no end time", async () => {
    const Err = SchedulesApiError as unknown as new (code: string) => Error;
    enable.mockRejectedValue(new Err("schedule_already_active"));
    await enableReconcileSchedule();
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs other failures without throwing", async () => {
    enable.mockRejectedValue(new Error("no token"));
    disable.mockRejectedValue(new Error("no token"));
    await expect(enableReconcileSchedule()).resolves.toBeUndefined();
    await expect(disableReconcileSchedule()).resolves.toBeUndefined();
    expect(logError).toHaveBeenCalledTimes(2);
  });
});
