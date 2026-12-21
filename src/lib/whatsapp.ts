/**
 * src/lib/whatsapp.ts
 * Thin Twilio WhatsApp wrapper, same shape as email.ts's send functions:
 * recipients from an env var only, never the DB; failures are logged and
 * returned, never thrown past the caller.
 *
 * Dormant until Twilio is set up: if TWILIO_ACCOUNT_SID or
 * TWILIO_AUTH_TOKEN is unset, every send is a no-op that logs and returns
 * success: false - the miner-down-alert cron calls this unconditionally and
 * must not fail because WhatsApp isn't configured yet. Production sends
 * also need an approved WhatsApp message template (TWILIO_TEMPLATE_SID) -
 * Twilio sandbox-only numbers work before that approval.
 */

import axios from "axios";
import type { MinerDownAlert } from "@/lib/services/minerDownAlertService";

const TWILIO_MESSAGES_URL = (accountSid: string) =>
  `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;

export interface WhatsAppSendResult {
  success: boolean;
  sent: number;
  error?: string;
}

function recipientNumbers(): string[] {
  return (process.env.MINER_DOWN_ALERT_WHATSAPP_NUMBERS || "")
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean);
}

/**
 * True once every Twilio env var this sender needs is set. Lets a caller
 * (e.g. a retry loop around sendMinerDownWhatsAppAlert) skip extra attempts
 * while WhatsApp is still dormant, instead of retrying a send that can only
 * ever return "not configured".
 */
export function isTwilioConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_WHATSAPP_FROM &&
    process.env.TWILIO_TEMPLATE_SID,
  );
}

/**
 * Sends one WhatsApp message per number in MINER_DOWN_ALERT_WHATSAPP_NUMBERS
 * using the pre-approved template named by TWILIO_TEMPLATE_SID, with the
 * miner names/customers/down-since times as template variables.
 */
export async function sendMinerDownWhatsAppAlert(
  alerts: MinerDownAlert[],
): Promise<WhatsAppSendResult> {
  if (alerts.length === 0) return { success: true, sent: 0 };

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  const templateSid = process.env.TWILIO_TEMPLATE_SID;

  if (!accountSid || !authToken) {
    console.log(
      "[WhatsApp] TWILIO_ACCOUNT_SID/TWILIO_AUTH_TOKEN not set - skipping WhatsApp alert (email alert is unaffected).",
    );
    return { success: false, sent: 0, error: "Twilio not configured" };
  }
  if (!from || !templateSid) {
    console.log(
      "[WhatsApp] TWILIO_WHATSAPP_FROM/TWILIO_TEMPLATE_SID not set - skipping WhatsApp alert.",
    );
    return {
      success: false,
      sent: 0,
      error: "Twilio sender/template not configured",
    };
  }

  const numbers = recipientNumbers();
  if (numbers.length === 0) {
    console.log(
      "[WhatsApp] MINER_DOWN_ALERT_WHATSAPP_NUMBERS not set - skipping WhatsApp alert.",
    );
    return { success: false, sent: 0, error: "No recipients" };
  }

  // Twilio's Content API takes the template's variables as a single JSON
  // object keyed by placeholder index ("1", "2", ...). The template is
  // "Miner {{1}} for {{2}} went offline at {{3}}" - only the first alert is
  // used as the template's subject when several miners went down in the
  // same run; the email covers the full list.
  const first = alerts[0];
  const contentVariables = JSON.stringify({
    1: first.minerName,
    2: first.customerName ?? "Unknown customer",
    3: first.downSince.toISOString(),
  });

  let sent = 0;
  let lastError: string | undefined;
  for (const to of numbers) {
    try {
      const body = new URLSearchParams({
        From: `whatsapp:${from}`,
        To: `whatsapp:${to}`,
        ContentSid: templateSid,
        ContentVariables: contentVariables,
      });
      await axios.post(TWILIO_MESSAGES_URL(accountSid), body, {
        auth: { username: accountSid, password: authToken },
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        timeout: 15000,
      });
      sent++;
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Unknown error";
      console.error(`[WhatsApp] Failed to send to ${to}:`, lastError);
    }
  }

  return { success: sent > 0, sent, error: sent === 0 ? lastError : undefined };
}
