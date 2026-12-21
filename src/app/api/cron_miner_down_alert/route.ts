import { NextRequest, NextResponse } from "next/server";
import { checkMinerDownStatus } from "@/lib/services/minerDownAlertService";
import { sleep, waitForDatabase } from "@/lib/services/cronRetry";
import { sendCronFailureEmail, sendMinerDownAlertEmail } from "@/lib/email";
import { isTwilioConfigured, sendMinerDownWhatsAppAlert } from "@/lib/whatsapp";

export const maxDuration = 300;

/** Delay between send attempts, after the 1st - 3 total attempts. */
const SEND_RETRY_DELAYS_MS = [2000, 5000];

/**
 * Retries a notification send up to 3 total attempts (mirrors the
 * MAX_ATTEMPTS=3 pattern walletPaymentEmailService uses) so one transient
 * SMTP/Twilio blip doesn't silently drop a real miner-down alert. The send
 * functions already swallow their own errors and return
 * { success: boolean, ... } rather than throwing, so this checks `.success`
 * rather than try/catch.
 */
async function withSendRetry<T extends { success: boolean }>(
  send: () => Promise<T>,
  label: string,
): Promise<T> {
  let result = await send();
  for (let attempt = 0; attempt < SEND_RETRY_DELAYS_MS.length; attempt++) {
    if (result.success) return result;
    const delayMs = SEND_RETRY_DELAYS_MS[attempt];
    console.warn(
      `[Miner Down Alert Cron] ${label} failed, retrying in ${delayMs}ms (attempt ${attempt + 2}/${SEND_RETRY_DELAYS_MS.length + 1})`,
    );
    await sleep(delayMs);
    result = await send();
  }
  return result;
}

/**
 * GET /api/cron_miner_down_alert
 *
 * Vercel cron endpoint, protected by CRON_SECRET. Hourly. Checks every
 * AUTO miner's live Luxor/Braiins status and alerts admin (email +
 * WhatsApp, once Twilio is configured) the moment a miner flips from up to
 * down, and again when it recovers. See minerDownAlertService for the
 * transition logic - no debounce, the first offline check alerts.
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    await waitForDatabase("cron_miner_down_alert");
    const result = await checkMinerDownStatus();

    console.log(
      `[Miner Down Alert Cron] checked ${result.checkedMiners} miner(s): ${result.newlyDown.length} newly down, ${result.recovered.length} recovered`,
    );

    try {
      await withSendRetry(() => sendMinerDownAlertEmail(result), "email");
    } catch (error) {
      // Email failure must never fail the cron - the MinerLiveStatus rows
      // checkMinerDownStatus already wrote succeeded independently.
      console.error(
        "[Miner Down Alert Cron] Failed to send summary email:",
        error,
      );
    }

    try {
      // Skip the retry loop entirely while Twilio isn't set up yet - every
      // attempt would just return "not configured", so retrying would only
      // burn ~7s of every hourly run for no benefit.
      if (isTwilioConfigured()) {
        await withSendRetry(
          () => sendMinerDownWhatsAppAlert(result.newlyDown),
          "WhatsApp",
        );
      } else {
        await sendMinerDownWhatsAppAlert(result.newlyDown);
      }
    } catch (error) {
      // Same rule: WhatsApp (dormant until Twilio is configured) never
      // fails the cron.
      console.error(
        "[Miner Down Alert Cron] Failed to send WhatsApp alert:",
        error,
      );
    }

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[Miner Down Alert Cron] fatal -", error);
    await sendCronFailureEmail("cron_miner_down_alert", message, "admin");
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 },
    );
  }
}
