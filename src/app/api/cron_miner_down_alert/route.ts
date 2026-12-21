import { NextRequest, NextResponse } from "next/server";
import { checkMinerDownStatus } from "@/lib/services/minerDownAlertService";
import { waitForDatabase } from "@/lib/services/cronRetry";
import { sendCronFailureEmail, sendMinerDownAlertEmail } from "@/lib/email";
import { sendMinerDownWhatsAppAlert } from "@/lib/whatsapp";

export const maxDuration = 300;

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
      await sendMinerDownAlertEmail(result);
    } catch (error) {
      // Email failure must never fail the cron - the MinerLiveStatus rows
      // checkMinerDownStatus already wrote succeeded independently.
      console.error(
        "[Miner Down Alert Cron] Failed to send summary email:",
        error,
      );
    }

    try {
      await sendMinerDownWhatsAppAlert(result.newlyDown);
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
