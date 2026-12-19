import { Schedules, SchedulesApiError } from "@vercel/schedules";

/** Key of the schedule in vercel.json. */
export const RECONCILE_SCHEDULE_NAME = "binance-deposit-reconcile";

/** How long the reconcile cron keeps running after a checkout is opened. */
export const RECONCILE_SCHEDULE_WINDOW_MS = 30 * 60 * 1000;

/**
 * Runs the reconcile cron (every 5 minutes, per vercel.json) for the next 30
 * minutes; Vercel disables it again after that. Calling it again pushes the
 * end time out. Never throws: checkout must not fail because of scheduling.
 */
export async function enableReconcileSchedule() {
  try {
    await Schedules.enable({
      name: RECONCILE_SCHEDULE_NAME,
      until: Date.now() + RECONCILE_SCHEDULE_WINDOW_MS,
    });
  } catch (error) {
    // Already enabled with no end time, so it's running anyway.
    if (
      error instanceof SchedulesApiError &&
      error.code === "schedule_already_active"
    ) {
      return;
    }
    console.error("Could not enable the Binance reconcile schedule:", error);
  }
}

/** Stops the reconcile cron until the next checkout. Never throws. */
export async function disableReconcileSchedule() {
  try {
    await Schedules.disable({ name: RECONCILE_SCHEDULE_NAME });
  } catch (error) {
    console.error("Could not disable the Binance reconcile schedule:", error);
  }
}
