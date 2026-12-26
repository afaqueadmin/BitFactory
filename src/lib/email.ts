import nodemailer from "nodemailer";
import { withEmailSafety } from "@/lib/emailSafety";
import { maskWalletAddress } from "@/lib/walletCrypto";
import { readFileSync } from "fs";
import { join } from "path";
import {
  formatBillingMonthLong,
  formatBillingMonthRange,
  sortInvoiceLineItems,
} from "@/lib/accounting/hostingMonths";

// Utility function to format dates
const formatDate = (date: Date): string => {
  return new Date(date).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
};

// Utility function to format currency amounts with thousands separators
const formatCurrency = (amount: number): string => {
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

/**
 * Render HTML template with invoice data
 * Supports {{variable}} replacement and {{#if variable}}...{{else}}...{{/if}} conditionals
 */
export const renderInvoiceTemplate = (
  template: string,
  data: Record<string, string | number | boolean | null | undefined>,
): string => {
  let html = template;

  // FIRST: Process conditionals BEFORE variable replacement
  // This ensures {{#if hardwareModel}}{{hardwareModel}}{{else}}default{{/if}} works correctly
  const conditionalRegex = /{{#if\s+(\w+)\s*}}([\s\S]*?){{\/if}}/g;
  html = html.replace(conditionalRegex, (match, variable, content) => {
    const value = data[variable];
    // Properly handle boolean false: false, null, undefined, and "" should not show content
    const shouldShow =
      value !== null && value !== undefined && value !== "" && value !== false;

    console.log(`[TEMPLATE] Conditional {{#if ${variable}}}:`, {
      value,
      type: typeof value,
      shouldShow,
    });

    // Check if there's an {{else}} clause
    const elseRegex = /^([\s\S]*?){{else}}([\s\S]*)$/;
    const elseMatch = content.match(elseRegex);

    if (elseMatch) {
      // Has {{else}} clause
      const ifContent = elseMatch[1];
      const elseContent = elseMatch[2];
      return shouldShow ? ifContent : elseContent;
    } else {
      // No {{else}} clause
      return shouldShow ? content : "";
    }
  });

  // SECOND: Process variable replacements AFTER conditionals are resolved
  Object.keys(data).forEach((key) => {
    const regex = new RegExp(`{{${key}}}`, "g");
    const value = data[key] ?? "";
    html = html.replace(regex, String(value));
  });

  return html;
};

// Create a transporter using SMTP. Outside production, mail is redirected (see emailSafety).
const transporter = withEmailSafety(
  nodemailer.createTransport({
    service: process.env.EMAIL_SERVICE,
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || "587"),
    secure: process.env.SMTP_SECURE === "true",
    // Nodemailer's defaults (2 min connect, 10 min socket) let a stuck SMTP
    // server hold a request far past the platform's time limit.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASSWORD,
    },
  }),
);

// CC email for all invoice communications
const CC_INVOICE_EMAIL =
  process.env.CC_INVOICES_EMAIL || "invoices@bitfactory.ae";

// Dedupe a caller-built CC list (RM + invoices inbox), falling back to the
// invoices inbox alone when none is given.
const normalizeCcEmails = (ccEmails?: string[]): string[] =>
  Array.from(
    new Set(
      (ccEmails && ccEmails.length > 0 ? ccEmails : [CC_INVOICE_EMAIL]).filter(
        Boolean,
      ),
    ),
  );

// Reply-To email for all invoice communications
const REPLY_TO_EMAILS =
  `${process.env.CC_INVOICES_EMAIL}, ${process.env.CC_SUPPORT_EMAIL}` ||
  "invoices@bitfactory.ae";

export const sendWelcomeEmail = async (email: string, tempPassword: string) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Welcome to BitFactory - Your Account Details",
    html: `
      <h1>Welcome to BitFactory!</h1>
      <p>Your account has been created successfully. Here are your login credentials:</p>
      <p><strong>URL:</strong><a href="https://my.bitfactory.ae" target="_blank"> my.bitfactory.ae</a></p>
      <p><strong>Username:</strong> ${escapeHtml(email)}</p>
      <p><strong>Temporary Password:</strong> ${tempPassword}</p>
      <p>For security reasons, please change your password immediately after logging in.</p>
      <p>If you have any questions, please don't hesitate to contact our support team.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending welcome email:", error);
    return { success: false, error };
  }
};

/** Sign-in details for a self-registered simulated (SIMULATED) account. */
export const sendSimulatedWelcomeEmail = async (
  email: string,
  name: string,
  tempPassword: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Your BitFactory Simulated Account",
    html: `
      <h1>Welcome to BitFactory, ${escapeHtml(name)}!</h1>
      <p>Your simulated account is ready. It shows how a real BitFactory miner performs and earns, starting from today, with a simulated starting balance - no money involved.</p>
      <p><strong>URL:</strong><a href="https://my.bitfactory.ae" target="_blank"> my.bitfactory.ae</a></p>
      <p><strong>Username:</strong> ${escapeHtml(email)}</p>
      <p><strong>Temporary Password:</strong> ${tempPassword}</p>
      <p>For security reasons, please change your password after logging in. You'll also be asked to set up two-factor authentication.</p>
      <p>If you didn't sign up for a simulated account, you can ignore this email.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending simulated welcome email:", error);
    return { success: false, error };
  }
};

/** A customer's own request for a simulated account was approved. */
export const sendSimulatedAccountReadyEmail = async (
  email: string,
  name: string | null,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Your BitFactory Simulated Account Is Ready",
    html: `
      <h1>Your simulated account is ready${name ? `, ${escapeHtml(name)}` : ""}!</h1>
      <p>Your account now shows how a real BitFactory miner performs and earns, starting from today, with a simulated starting balance - no money involved.</p>
      <p>Log in as usual at <a href="https://my.bitfactory.ae" target="_blank">my.bitfactory.ae</a> with your existing email and password.</p>
      <p>If you have any questions, please don't hesitate to contact our support team.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending simulated account ready email:", error);
    return { success: false, error };
  }
};

export const sendPasswordResetEmail = async (
  email: string,
  tempPassword: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Password Reset Request - BitFactory",
    html: `
      <h1>Password Reset</h1>
      <p>Your password has been reset successfully. Here are your updated login credentials:</p>
      <p><strong>URL:</strong><a href="https://my.bitfactory.ae" target="_blank"> my.bitfactory.ae</a></p>
      <p><strong>Username:</strong> ${email}</p>
      <p><strong>Temporary Password:</strong> ${tempPassword}</p>
      <p>For security reasons, please change your password immediately after logging in.</p>
      <p>If you did not request this password reset, please contact our support team immediately.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending password reset email:", error);
    return { success: false, error };
  }
};

/**
 * C-1: the forgotten-password link. Nothing about the account has changed
 * when this is sent - the password only changes if the link is used.
 */
export const sendPasswordResetLinkEmail = async (
  email: string,
  details: { resetUrl: string; validMinutes: number; ipAddress: string },
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Reset Your Password - BitFactory",
    html: `
      <h1>Reset your password</h1>
      <p>Someone asked to reset the password for your BitFactory account (${escapeHtml(email)}). To choose a new password, use this link:</p>
      <p><a href="${escapeHtml(details.resetUrl)}" target="_blank" rel="noopener noreferrer"><strong>Reset my password</strong></a></p>
      <p>The link works once and expires in ${details.validMinutes} minutes. If your account has two-factor authentication, you'll also need a code from your authenticator app or a backup code.</p>
      <p>If you didn't ask for this, you can ignore this email: your password hasn't been changed. The request came from IP address ${escapeHtml(details.ipAddress)}.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending password reset link email:", error);
    return { success: false, error };
  }
};

/**
 * Sent when an admin adds a secondary sign-in email to an account: a link to
 * choose its own password (the same /reset-password page and token as a
 * forgotten-password reset, valid longer). Two-factor setup follows at the
 * first sign-in.
 */
export const sendLoginInviteEmail = async (
  email: string,
  details: { setPasswordUrl: string; validHours: number; accountName: string },
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "You've Been Given Access To A BitFactory Account",
    html: `
      <h1>Set up your BitFactory sign-in</h1>
      <p>Our team has given ${escapeHtml(email)} its own sign-in to the BitFactory account of ${escapeHtml(details.accountName)}. To choose your password, use this link:</p>
      <p><a href="${escapeHtml(details.setPasswordUrl)}" target="_blank" rel="noopener noreferrer"><strong>Choose my password</strong></a></p>
      <p>The link works once and expires in ${details.validHours} hours. After choosing a password, sign in at <a href="https://my.bitfactory.ae" target="_blank">my.bitfactory.ae</a> with this email; you'll be asked to set up two-factor authentication with an authenticator app.</p>
      <p>If you weren't expecting this, please contact our support team.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending login invite email:", error);
    return { success: false, error };
  }
};

/**
 * Sent whenever a user changes their own password via the self-service flow
 * (src/app/api/user/change-password/route.ts). Unlike sendPasswordResetEmail
 * (admin/franchisee sets a new password for someone else, so the recipient
 * needs to be told what it is), this is a pure notification - the user just
 * typed the new password themselves, so it is deliberately left out of the
 * email. Sending this successfully is a precondition for the password change
 * being persisted - see the caller.
 */
/**
 * M-5: tells the account owner a security setting changed (2FA on/off,
 * passkey added/removed, email changed), with where it came from and what to
 * do if it wasn't them. Callers treat a failed send as non-fatal.
 */
export const sendSecurityAlertEmail = async (
  email: string,
  alert: {
    subject: string;
    heading: string;
    message: string;
    ipAddress: string;
    userAgent: string;
    at?: Date;
  },
) => {
  const at = alert.at ?? new Date();
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: `${alert.subject} - BitFactory`,
    html: `
      <h1>${escapeHtml(alert.heading)}</h1>
      <p>${escapeHtml(alert.message)}</p>
      <table style="border-collapse: collapse;">
        <tr>
          <td style="padding: 4px 12px 4px 0;"><strong>Account:</strong></td>
          <td style="padding: 4px 0;">${escapeHtml(email)}</td>
        </tr>
        <tr>
          <td style="padding: 4px 12px 4px 0;"><strong>Date &amp; Time:</strong></td>
          <td style="padding: 4px 0;">${at.toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" })}</td>
        </tr>
        <tr>
          <td style="padding: 4px 12px 4px 0;"><strong>IP Address:</strong></td>
          <td style="padding: 4px 0;">${escapeHtml(alert.ipAddress)}</td>
        </tr>
        <tr>
          <td style="padding: 4px 12px 4px 0;"><strong>Device/Browser:</strong></td>
          <td style="padding: 4px 0;">${escapeHtml(alert.userAgent)}</td>
        </tr>
      </table>
      <p>If you made this change, no further action is required.</p>
      <p><strong>If you did not make this change, please contact our support team immediately</strong> - your account may be compromised.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending security alert email:", error);
    return { success: false, error };
  }
};

export const sendPasswordChangedNotificationEmail = async (
  email: string,
  details: { ipAddress: string; userAgent: string; changedAt: Date },
) => {
  const { ipAddress, userAgent, changedAt } = details;
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Your Password Was Changed - BitFactory",
    html: `
      <h1>Password Changed</h1>
      <p>This is a confirmation that the password for your BitFactory account (${escapeHtml(email)}) was just changed.</p>
      <table style="border-collapse: collapse;">
        <tr>
          <td style="padding: 4px 12px 4px 0;"><strong>Date &amp; Time:</strong></td>
          <td style="padding: 4px 0;">${changedAt.toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" })}</td>
        </tr>
        <tr>
          <td style="padding: 4px 12px 4px 0;"><strong>IP Address:</strong></td>
          <td style="padding: 4px 0;">${escapeHtml(ipAddress)}</td>
        </tr>
        <tr>
          <td style="padding: 4px 12px 4px 0;"><strong>Device/Browser:</strong></td>
          <td style="padding: 4px 0;">${escapeHtml(userAgent)}</td>
        </tr>
      </table>
      <p>If you made this change, no further action is required.</p>
      <p><strong>If you did not make this change, please contact our support team immediately</strong> - your account may be compromised.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending password changed notification email:", error);
    return { success: false, error };
  }
};

export interface SecurityEventDetails {
  ipAddress: string;
  userAgent: string;
  occurredAt: Date;
}

/**
 * Shared shell for the account-security notifications below (2FA, passkey and
 * email changes). Like sendPasswordChangedNotificationEmail these are pure
 * notifications - never put a credential or secret in them. `message` is an
 * HTML fragment, so callers must escapeHtml() any dynamic value they put in it.
 */
const sendSecurityNotificationEmail = async (params: {
  to: string;
  subject: string;
  heading: string;
  message: string;
  details: SecurityEventDetails;
  logLabel: string;
}) => {
  const { to, subject, heading, message, details, logLabel } = params;
  const mailOptions = {
    from: `BitFactory Admin <${process.env.SMTP_FROM}>`,
    to,
    subject,
    html: `
      <h1>${heading}</h1>
      <p>${message}</p>
      <table style="border-collapse: collapse;">
        <tr>
          <td style="padding: 4px 12px 4px 0;"><strong>Date &amp; Time:</strong></td>
          <td style="padding: 4px 0;">${details.occurredAt.toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" })}</td>
        </tr>
        <tr>
          <td style="padding: 4px 12px 4px 0;"><strong>IP Address:</strong></td>
          <td style="padding: 4px 0;">${escapeHtml(details.ipAddress)}</td>
        </tr>
        <tr>
          <td style="padding: 4px 12px 4px 0;"><strong>Device/Browser:</strong></td>
          <td style="padding: 4px 0;">${escapeHtml(details.userAgent)}</td>
        </tr>
      </table>
      <p>If you made this change, no further action is required.</p>
      <p><strong>If you did not make this change, please contact our support team immediately</strong> - your account may be compromised.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error(`Error sending ${logLabel} notification email:`, error);
    return { success: false, error };
  }
};

export const sendTwoFactorEnabledEmail = (
  email: string,
  details: SecurityEventDetails,
) =>
  sendSecurityNotificationEmail({
    to: email,
    subject: "Two-Factor Authentication Enabled - BitFactory",
    heading: "Two-Factor Authentication Enabled",
    message: `Two-factor authentication was just turned on for your BitFactory account (${escapeHtml(email)}).`,
    details,
    logLabel: "2FA enabled",
  });

export const sendTwoFactorDisabledEmail = (
  email: string,
  details: SecurityEventDetails,
) =>
  sendSecurityNotificationEmail({
    to: email,
    subject: "Two-Factor Authentication Disabled - BitFactory",
    heading: "Two-Factor Authentication Disabled",
    message: `Two-factor authentication was just turned off for your BitFactory account (${escapeHtml(email)}). Your account is now protected by your password alone.`,
    details,
    logLabel: "2FA disabled",
  });

export const sendPasskeyRegisteredEmail = (
  email: string,
  details: SecurityEventDetails,
) =>
  sendSecurityNotificationEmail({
    to: email,
    subject: "New Passkey Added - BitFactory",
    heading: "New Passkey Added",
    message: `A new passkey was just added to your BitFactory account (${escapeHtml(email)}). A passkey can be used to sign in to your account.`,
    details,
    logLabel: "passkey registered",
  });

export const sendPasskeyRemovedEmail = (
  email: string,
  details: SecurityEventDetails,
) =>
  sendSecurityNotificationEmail({
    to: email,
    subject: "Passkey Removed - BitFactory",
    heading: "Passkey Removed",
    message: `A passkey was just removed from your BitFactory account (${escapeHtml(email)}).`,
    details,
    logLabel: "passkey removed",
  });

// Goes to the OLD address on purpose: the person who owns the account before
// the change is the one who needs to spot an unauthorised one.
export const sendEmailChangeNotificationEmail = (
  oldEmail: string,
  newEmail: string,
  details: SecurityEventDetails,
) =>
  sendSecurityNotificationEmail({
    to: oldEmail,
    subject: "Your Account Email Was Changed - BitFactory",
    heading: "Account Email Changed",
    message: `The email address on your BitFactory account was just changed from ${escapeHtml(oldEmail)} to ${escapeHtml(newEmail)}.`,
    details,
    logLabel: "email change",
  });

export const sendWalletChangeRequestSubmittedEmail = async (
  email: string,
  requestedAddress: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Wallet Change Request Received - BitFactory",
    html: `
      <h1>Wallet Change Request Received</h1>
      <p>We've received a request to change your payout wallet address to:</p>
      <p><strong>${escapeHtml(maskWalletAddress(requestedAddress))}</strong></p>
      <p>This change will not take effect until an administrator reviews and approves it.</p>
      <p>If you did not request this, please contact our support team immediately.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending wallet change submitted email:", error);
    return { success: false, error };
  }
};

export const sendWalletChangeRequestApprovedEmail = async (
  email: string,
  oldAddress: string | null,
  newAddress: string,
  approvedAt: Date = new Date(),
) => {
  const freezeEnds = new Date(approvedAt.getTime() + 24 * 60 * 60 * 1000);
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Wallet Change Approved - BitFactory",
    html: `
      <h1>Wallet Change Approved</h1>
      <p>Your wallet change request has been approved by an administrator:</p>
      <p><strong>Previous:</strong> ${oldAddress ? escapeHtml(maskWalletAddress(oldAddress)) : "Not configured"}</p>
      <p><strong>New:</strong> ${escapeHtml(maskWalletAddress(newAddress))}</p>
      <p>For your security, payouts are frozen for 24 hours from approval, until ${freezeEnds.toUTCString()}. Our team updates the payout address on your behalf during this window.</p>
      <p><strong>If you did not request this, please contact our support team immediately.</strong></p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending wallet change approved email:", error);
    return { success: false, error };
  }
};

export const sendWalletChangeRequestRejectedEmail = async (
  email: string,
  rejectionReason: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Wallet Change Request Rejected - BitFactory",
    html: `
      <h1>Wallet Change Request Rejected</h1>
      <p>Your recent wallet change request was reviewed and rejected by an administrator.</p>
      <p><strong>Reason:</strong> ${rejectionReason}</p>
      <p>Your payout wallet address has not been changed. If you have questions, please contact our support team.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending wallet change rejected email:", error);
    return { success: false, error };
  }
};

export const sendSecondaryLoginRequestSubmittedEmail = async (
  email: string,
  requestedEmail: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Second Sign-in Email Request Received - BitFactory",
    html: `
      <h1>Second Sign-in Email Request Received</h1>
      <p>We've received a request to let this email sign in to your BitFactory account too:</p>
      <p><strong>${escapeHtml(requestedEmail)}</strong></p>
      <p>Nothing changes until an administrator reviews and approves it. Once approved, that address gets a link to choose its own password.</p>
      <p>If you did not request this, please contact our support team immediately.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending second sign-in request email:", error);
    return { success: false, error };
  }
};

export const sendSecondaryLoginRequestRejectedEmail = async (
  email: string,
  requestedEmail: string,
  rejectionReason: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Second Sign-in Email Request Rejected - BitFactory",
    html: `
      <h1>Second Sign-in Email Request Rejected</h1>
      <p>Your request to add <strong>${escapeHtml(requestedEmail)}</strong> as a second sign-in email was reviewed and rejected by an administrator.</p>
      <p><strong>Reason:</strong> ${escapeHtml(rejectionReason)}</p>
      <p>No sign-in email was added to your account. If you have questions, please contact our support team.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending second sign-in rejected email:", error);
    return { success: false, error };
  }
};

// Schedules are passed pre-formatted (formatPaymentSchedule), e.g.
// "Weekly (Monday)".
export const sendPaymentFrequencyChangeRequestSubmittedEmail = async (
  email: string,
  subaccountName: string,
  requestedSchedule: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Payment Frequency Change Request Received - BitFactory",
    html: `
      <h1>Payment Frequency Change Request Received</h1>
      <p>We've received a request to change the payout schedule on your subaccount <strong>${escapeHtml(subaccountName)}</strong> to:</p>
      <p><strong>${escapeHtml(requestedSchedule)}</strong></p>
      <p>This change will not take effect until an administrator reviews and approves it.</p>
      <p>If you did not request this, please contact our support team immediately.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error(
      "Error sending payment frequency change submitted email:",
      error,
    );
    return { success: false, error };
  }
};

export const sendPaymentFrequencyChangeRequestApprovedEmail = async (
  email: string,
  subaccountName: string,
  previousSchedule: string,
  newSchedule: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Payment Frequency Change Approved - BitFactory",
    html: `
      <h1>Payment Frequency Change Approved</h1>
      <p>Your payment frequency change request for subaccount <strong>${escapeHtml(subaccountName)}</strong> has been approved by an administrator:</p>
      <p><strong>Previous:</strong> ${escapeHtml(previousSchedule)}</p>
      <p><strong>New:</strong> ${escapeHtml(newSchedule)}</p>
      <p>Our team updates the payout schedule on your behalf; it may take a short while before the new schedule shows on your wallet page.</p>
      <p><strong>If you did not request this, please contact our support team immediately.</strong></p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error(
      "Error sending payment frequency change approved email:",
      error,
    );
    return { success: false, error };
  }
};

export const sendPaymentFrequencyChangeRequestRejectedEmail = async (
  email: string,
  rejectionReason: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Payment Frequency Change Request Rejected - BitFactory",
    html: `
      <h1>Payment Frequency Change Request Rejected</h1>
      <p>Your recent payment frequency change request was reviewed and rejected by an administrator.</p>
      <p><strong>Reason:</strong> ${escapeHtml(rejectionReason)}</p>
      <p>Your payout schedule has not been changed. If you have questions, please contact our support team.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error(
      "Error sending payment frequency change rejected email:",
      error,
    );
    return { success: false, error };
  }
};

export const sendFirmwareChangeRequestSubmittedEmail = async (
  email: string,
  minerName: string,
  requestedFirmware: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Firmware Change Request Received - BitFactory",
    html: `
      <h1>Firmware Change Request Received</h1>
      <p>We've received a request to change the firmware on your miner <strong>${escapeHtml(minerName)}</strong> to:</p>
      <p><strong>${escapeHtml(requestedFirmware)}</strong></p>
      <p>This change will not take effect until an administrator reviews and approves it.</p>
      <p>If you did not request this, please contact our support team immediately.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending firmware change submitted email:", error);
    return { success: false, error };
  }
};

export const sendFirmwareChangeRequestApprovedEmail = async (
  email: string,
  minerName: string,
  previousFirmware: string,
  newFirmware: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Firmware Change Approved - BitFactory",
    html: `
      <h1>Firmware Change Approved</h1>
      <p>Your firmware change request for miner <strong>${escapeHtml(minerName)}</strong> has been approved by an administrator:</p>
      <p><strong>Previous:</strong> ${escapeHtml(previousFirmware)}</p>
      <p><strong>New:</strong> ${escapeHtml(newFirmware)}</p>
      <p>Our team updates the firmware on your behalf; the miner may be briefly offline while this happens, and it may take a short while before the new firmware shows on your miners page.</p>
      <p><strong>If you did not request this, please contact our support team immediately.</strong></p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending firmware change approved email:", error);
    return { success: false, error };
  }
};

export const sendFirmwareChangeRequestRejectedEmail = async (
  email: string,
  minerName: string,
  rejectionReason: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: "Firmware Change Request Rejected - BitFactory",
    html: `
      <h1>Firmware Change Request Rejected</h1>
      <p>Your firmware change request for miner <strong>${escapeHtml(minerName)}</strong> was reviewed and rejected by an administrator.</p>
      <p><strong>Reason:</strong> ${escapeHtml(rejectionReason)}</p>
      <p>Your miner's firmware has not been changed. If you have questions, please contact our support team.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending firmware change rejected email:", error);
    return { success: false, error };
  }
};

export const sendInvoicePaymentReceivedEmail = async (
  email: string,
  invoiceNumber: string,
  amountUsdt: number,
  paymentSource: string,
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: email,
    subject: `Payment Received - Invoice ${invoiceNumber} - BitFactory`,
    html: `
      <h1>Payment Received</h1>
      <p>We've received your payment of <strong>${escapeHtml(amountUsdt.toFixed(2))} USDT</strong> (${escapeHtml(paymentSource)}) for invoice <strong>${escapeHtml(invoiceNumber)}</strong>.</p>
      <p>The invoice is now marked as paid. Thank you!</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending payment received email:", error);
    return { success: false, error };
  }
};

/**
 * Tells the accounts team (invoices inbox, cc admin) that a Binance deposit
 * was over the invoice total + tolerance. The invoice was set to PROCESSING
 * with no payment recorded: accounts marks it paid and adds the payment.
 */
export const sendBinanceOverpaymentEmail = async (details: {
  invoiceNumber: string;
  customerName: string | null;
  customerEmail: string;
  invoiceTotal: string;
  amountPaid: string;
  coin: string;
  network: string;
  binanceTxId: string;
  onChainTxId: string;
  receivedAt: Date;
}) => {
  const customer = details.customerName
    ? `${details.customerName} (${details.customerEmail})`
    : details.customerEmail;
  const row = (label: string, value: string) =>
    `<tr><td style="padding: 4px 12px 4px 0;"><strong>${label}</strong></td><td style="padding: 4px 0;">${escapeHtml(value)}</td></tr>`;

  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: CC_INVOICE_EMAIL,
    cc: "admin@bitfactory.ae",
    subject: `Binance overpayment - Invoice ${details.invoiceNumber} needs review`,
    html: `
      <h1>Binance overpayment needs review</h1>
      <p>A Binance deposit for invoice <strong>${escapeHtml(details.invoiceNumber)}</strong> was more than the invoice total plus the overpayment tolerance, so it was not applied automatically.</p>
      <p>The invoice is now <strong>Processing</strong>. No payment entry was recorded. Please mark it paid and add the payment manually.</p>
      <table style="border-collapse: collapse;">
        ${row("Customer", customer)}
        ${row("Invoice", details.invoiceNumber)}
        ${row("Invoice total", `${details.invoiceTotal} ${details.coin}`)}
        ${row("Amount paid", `${details.amountPaid} ${details.coin}`)}
        ${row("Network", details.network)}
        ${row("Binance transaction ID", details.binanceTxId)}
        ${row("On-chain transaction ID", details.onChainTxId)}
        ${row("Received", details.receivedAt.toISOString())}
      </table>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending Binance overpayment email:", error);
    return { success: false, error };
  }
};

export const sendInvoiceEmail = async (
  email: string,
  customerName: string,
  invoiceNumber: string,
  totalAmount: number,
  dueDate: Date,
  issuedDate: Date,
  ccEmails?: string[],
) => {
  const ccInvoicesEmail = process.env.CC_INVOICES_EMAIL;
  // Build CC list: use provided ccEmails if available, otherwise use default
  const ccList =
    ccEmails && ccEmails.length > 0 ? ccEmails.join(",") : ccInvoicesEmail;
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    replyTo: REPLY_TO_EMAILS,
    to: email,
    cc: ccList,
    subject: `Invoice ${invoiceNumber} from BitFactory`,
    html: `
      <h1>Invoice Notification</h1>
      <p>Dear ${customerName},</p>
      <p>Your invoice from BitFactory is now ready. Please find the details below:</p>
      <br>
      <table style="width: 100%; border-collapse: collapse;">
        <tr style="background-color: #f5f5f5;">
          <td style="padding: 10px; border: 1px solid #ddd;"><strong>Invoice Number</strong></td>
          <td style="padding: 10px; border: 1px solid #ddd;">${invoiceNumber}</td>
        </tr>
        <tr>
          <td style="padding: 10px; border: 1px solid #ddd;"><strong>Amount</strong></td>
          <td style="padding: 10px; border: 1px solid #ddd;">${formatCurrency(totalAmount)}</td>
        </tr>
        <tr style="background-color: #f5f5f5;">
          <td style="padding: 10px; border: 1px solid #ddd;"><strong>Issued Date</strong></td>
          <td style="padding: 10px; border: 1px solid #ddd;">${formatDate(issuedDate)}</td>
        </tr>
        <tr>
          <td style="padding: 10px; border: 1px solid #ddd;"><strong>Due Date</strong></td>
          <td style="padding: 10px; border: 1px solid #ddd;">${formatDate(dueDate)}</td>
        </tr>
      </table>
      <br>
      <p>Please log in to your BitFactory account to view the complete invoice details.</p>
      <p><strong>Login URL:</strong> <a href="https://my.bitfactory.ae" target="_blank">my.bitfactory.ae</a></p>
      <br>
      <p>If you have any questions about this invoice, please contact our invoices team at <a href="mailto:${ccInvoicesEmail}">${ccInvoicesEmail}</a>.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending invoice email:", error);
    return { success: false, error };
  }
};

export const sendCronRunSuccessfulEmail = async (userCount: number) => {
  const date = new Date();
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: process.env.SMTP_USER,
    subject: "Cron run successfully - BitFactory",
    html: `
      <h1>Cron</h1>
      <p>Cost deduction cron run successfully for ${userCount} users.</p>
      <p>Cron ran at ${date}.</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending cron success email:", error);
    return { success: false, error };
  }
};

/** Where the success emails of the smaller crons go. */
const CRON_DEVELOPER_EMAIL = "webdeveloper.sas@gmail.com";

/**
 * "Cron run: <name>" success email to the developer, with one line per
 * fact the cron reports (e.g. rows written).
 */
export const sendCronSuccessEmailToDeveloper = async (
  cronName: string,
  lines: string[],
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: CRON_DEVELOPER_EMAIL,
    subject: `Cron run: ${cronName} - BitFactory`,
    html: `
      <h1>${cronName}</h1>
      <p>Ran successfully at ${new Date().toISOString()}.</p>
      ${lines.map((line) => `<p>${line}</p>`).join("")}
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error(`Error sending ${cronName} success email:`, error);
    return { success: false, error };
  }
};

/**
 * "⚠️ FAILED Cron run: <name>" email for a cron that died before finishing
 * (e.g. database unreachable), so a failed run is announced rather than only
 * noticed by its usual email not arriving. `recipient` matches where that
 * cron's normal email goes: "admin" = SMTP_USER, "developer" =
 * CRON_DEVELOPER_EMAIL.
 */
export const sendCronFailureEmail = async (
  cronName: string,
  message: string,
  recipient: "admin" | "developer",
) => {
  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: recipient === "admin" ? process.env.SMTP_USER : CRON_DEVELOPER_EMAIL,
    cc: process.env.CC_DEV_EMAIL,
    subject: `⚠️ FAILED Cron run: ${cronName} - BitFactory`,
    html: `
      <h1>${cronName}</h1>
      <p>Failed at ${new Date().toISOString()}. Nothing after this point was written.</p>
      <p style="color:#c62828;">${message}</p>
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error(`Error sending ${cronName} failure email:`, error);
    return { success: false, error };
  }
};

interface PoolCronDaySummary {
  date: string;
  results: Array<{
    pool: string;
    subaccountName: string;
    status: "written" | "pending" | "skipped" | "error";
    error?: string;
    note?: string;
  }>;
}

/**
 * Sends a per-run summary for the pool-history crons (subaccount daily
 * snapshot, and later worker/transaction crons) — every run, not just
 * failures, so a missed/silently-broken run is visible by its absence
 * rather than needing to be noticed in Vercel's logs.
 */
export const sendPoolCronSummaryEmail = async (params: {
  cronName: string;
  days: PoolCronDaySummary[];
}) => {
  const { cronName, days } = params;
  const date = new Date();

  const allResults = days.flatMap((d) => d.results);
  const written = allResults.filter((r) => r.status === "written").length;
  const pending = allResults.filter((r) => r.status === "pending");
  const skipped = allResults.filter((r) => r.status === "skipped").length;
  const errors = allResults.filter((r) => r.status === "error");

  const errorRows = errors
    .map(
      (e) =>
        `<li>${e.pool}/${e.subaccountName}: ${e.error || "unknown error"}</li>`,
    )
    .join("");

  const pendingRows = pending
    .map(
      (p) =>
        `<li>${p.pool}/${p.subaccountName}: ${p.note || "pool hadn't finalized this date yet"}</li>`,
    )
    .join("");

  const dayRows = days
    .map((d) => {
      const dayWritten = d.results.filter((r) => r.status === "written").length;
      const dayPending = d.results.filter((r) => r.status === "pending").length;
      const daySkipped = d.results.filter((r) => r.status === "skipped").length;
      const dayErrors = d.results.filter((r) => r.status === "error").length;
      return `<li>${d.date}: ${dayWritten} written, ${dayPending} pending (not yet finalized by the pool), ${daySkipped} already up to date, ${dayErrors} error(s)</li>`;
    })
    .join("");

  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: process.env.SMTP_USER,
    cc: process.env.CC_DEV_EMAIL,
    subject: `${errors.length > 0 ? "⚠️ " : pending.length > 0 ? "⏳ " : ""}Cron run: ${cronName} - BitFactory`,
    html: `
      <h1>${cronName}</h1>
      <p>Ran at ${date.toISOString()}.</p>
      <p><strong>${written}</strong> written, <strong>${pending.length}</strong> pending (pool hasn't finalized yet), <strong>${skipped}</strong> already up to date, <strong>${errors.length}</strong> error(s).</p>
      <h3>Per day</h3>
      <ul>${dayRows}</ul>
      ${
        pending.length > 0
          ? `<h3 style="color:#e6a817;">Pending — not written yet, will retry</h3><ul>${pendingRows}</ul>`
          : ""
      }
      ${
        errors.length > 0
          ? `<h3 style="color:#c62828;">Errors</h3><ul>${errorRows}</ul>`
          : ""
      }
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error(`Error sending ${cronName} summary email:`, error);
    return { success: false, error };
  }
};

interface RangeCronSectionSummary {
  subaccountName: string;
  status: "written" | "error";
  fetched: number;
  written: number;
  error?: string;
}

/**
 * Summary email for cron_pool_worker_transactions — its two fetches
 * (worker-level metrics, transaction ledger) each cover a date RANGE per
 * subaccount in one call, rather than one row per day like the other pool
 * crons, so the report is shaped around "per subaccount, per section"
 * rather than "per day".
 */
export const sendWorkerTransactionCronSummaryEmail = async (params: {
  startDate: string;
  endDate: string;
  workerResults: RangeCronSectionSummary[];
  transactionResults: RangeCronSectionSummary[];
  /** Set when the run died before finishing (e.g. database unreachable). */
  fatalError?: string;
}) => {
  const { startDate, endDate, workerResults, transactionResults, fatalError } =
    params;
  const date = new Date();

  const section = (label: string, results: RangeCronSectionSummary[]) => {
    const totalFetched = results.reduce((sum, r) => sum + r.fetched, 0);
    const totalWritten = results.reduce((sum, r) => sum + r.written, 0);
    const errors = results.filter((r) => r.status === "error");
    const errorRows = errors
      .map((e) => `<li>${e.subaccountName}: ${e.error || "unknown error"}</li>`)
      .join("");
    return `
      <h3>${label}</h3>
      <p>${results.length} subaccount(s) checked, ${totalFetched} row(s) fetched, ${totalWritten} new row(s) written, ${errors.length} error(s).</p>
      ${errors.length > 0 ? `<ul style="color:#c62828;">${errorRows}</ul>` : ""}
    `;
  };

  const hasErrors =
    workerResults.some((r) => r.status === "error") ||
    transactionResults.some((r) => r.status === "error");

  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: process.env.SMTP_USER,
    cc: process.env.CC_DEV_EMAIL,
    subject: `${fatalError ? "⚠️ FAILED " : hasErrors ? "⚠️ " : ""}Cron run: cron_pool_worker_transactions - BitFactory`,
    html: `
      <h1>cron_pool_worker_transactions</h1>
      <p>Ran at ${date.toISOString()}, covering ${startDate} to ${endDate}.</p>
      ${
        fatalError
          ? `<h3 style="color:#c62828;">Run failed — nothing after this point was written</h3><p style="color:#c62828;">${fatalError}</p>`
          : ""
      }
      ${section("Worker-level metrics", workerResults)}
      ${section("Transactions", transactionResults)}
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error(
      "Error sending cron_pool_worker_transactions summary email:",
      error,
    );
    return { success: false, error };
  }
};

interface HashrateBenchmarkAlertSummary {
  minerName: string;
  customerName: string | null;
  date: string;
  actualHashrateThs: number;
  benchmarkHashrateThs: number;
  shortfallPct: number;
}

/**
 * Summary email for cron_hashrate_benchmark_alert. Reads only from
 * PoolWorkerDailyMetric/MinerHashrateBenchmark (never calls a pool API
 * itself), so this always has a result to report even when nothing is below
 * benchmark - matching the other pool-cron summary emails' always-send
 * behavior.
 */
export const sendHashrateBenchmarkAlertEmail = async (params: {
  checkedMiners: number;
  daysChecked: string[];
  alerts: HashrateBenchmarkAlertSummary[];
}) => {
  const { checkedMiners, daysChecked, alerts } = params;
  const date = new Date();

  const alertRows = alerts
    .map(
      (a) =>
        `<li>${a.minerName}${a.customerName ? ` (${a.customerName})` : ""} — ${a.date}: ${a.actualHashrateThs.toFixed(2)} TH/s vs benchmark ${a.benchmarkHashrateThs.toFixed(2)} TH/s (${a.shortfallPct.toFixed(1)}% below)</li>`,
    )
    .join("");

  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    to: process.env.SMTP_USER,
    cc: process.env.CC_DEV_EMAIL,
    subject: `${alerts.length > 0 ? "⚠️ " : ""}Cron run: cron_hashrate_benchmark_alert - BitFactory`,
    html: `
      <h1>cron_hashrate_benchmark_alert</h1>
      <p>Ran at ${date.toISOString()}, checking ${checkedMiners} miner(s) with a configured benchmark over ${daysChecked.join(", ")}.</p>
      ${
        alerts.length > 0
          ? `<h3 style="color:#c62828;">${alerts.length} miner-day(s) below benchmark</h3><ul>${alertRows}</ul>`
          : `<p>All monitored miners were at or above their configured benchmark.</p>`
      }
      <br>
      <p>Best regards,</p>
      <p>The BitFactory Team</p>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error(
      "Error sending cron_hashrate_benchmark_alert summary email:",
      error,
    );
    return { success: false, error };
  }
};

// Send invoice cancellation email
export const sendInvoiceCancellationEmail = async (
  email: string,
  customerName: string,
  invoiceNumber: string,
  totalAmount: number,
  dueDate: Date,
  ccEmails?: string[],
) => {
  const { generateInvoiceCancellationEmailHTML } =
    await import("./email-templates/cancellation-email");

  const htmlContent = generateInvoiceCancellationEmailHTML(
    customerName,
    invoiceNumber,
    totalAmount,
    dueDate,
  );

  const normalizedCcEmails = normalizeCcEmails(ccEmails);

  const mailOptions = {
    from:
      `BitFactory Admin <${process.env.SMTP_FROM}>` || "noreply@bitfactory.com",
    replyTo: REPLY_TO_EMAILS,
    to: email,
    cc: normalizedCcEmails.join(","),
    subject: `Invoice ${invoiceNumber} - Cancellation Notice`,
    html: htmlContent,
  };

  try {
    await transporter.sendMail(mailOptions);
    return { success: true, ccEmails: normalizedCcEmails };
  } catch (error) {
    console.error("Error sending invoice cancellation email:", error);
    return { success: false, error };
  }
};

/**
 * Send invoice with PDF attachment and CC to invoices@bitfactory.ae
 */
export const sendInvoiceEmailWithPDF = async (
  email: string,
  customerName: string,
  invoiceNumber: string,
  totalAmount: number | string,
  issuedDate: Date,
  dueDate: Date,
  totalMiners: number,
  unitPrice: number | string,
  invoiceId: string,
  pdfBuffer: Buffer,
  ccEmails?: string[],
  cryptoPaymentUrl?: string | null,
  lineItems?: InvoicePdfLineItem[] | null,
  invoiceType?: string | null,
  hardwareModel?: string | null,
  repair?: RepairInvoiceDetails | null,
) => {
  try {
    // Load email template
    const emailTemplatePath = join(
      process.cwd(),
      "src/lib/email-templates/invoice-email.html",
    );
    const emailTemplate = readFileSync(emailTemplatePath, "utf-8");

    const hasLineItems = !!(lineItems && lineItems.length > 0);

    // Render email template with invoice data
    const emailData = {
      invoiceNumber,
      customerName,
      status: "ISSUED",
      issuedDate: formatDate(issuedDate),
      dueDate: formatDate(dueDate),
      totalMiners,
      unitPrice: formatCurrency(Number(unitPrice)),
      totalAmount: formatCurrency(Number(totalAmount)),
      cryptoPaymentUrl: cryptoPaymentUrl || "",
      hasCryptoPayment: !!cryptoPaymentUrl,
      hasLineItems,
      lineItemsTable: hasLineItems
        ? buildLineItemsTableHtml(
            totalMiners,
            unitPrice,
            totalAmount,
            hardwareModel,
            lineItems,
            invoiceType,
            repair,
          )
        : "",
    };

    console.log("[EMAIL] Crypto payment data:", {
      cryptoPaymentUrl,
      hasCryptoPayment: !!cryptoPaymentUrl,
      urlType: typeof cryptoPaymentUrl,
    });

    const htmlContent = renderInvoiceTemplate(emailTemplate, emailData);

    // Build CC list: use provided ccEmails if available, otherwise use default
    const ccList =
      ccEmails && ccEmails.length > 0
        ? ccEmails.join(",")
        : CC_INVOICE_EMAIL || "invoices@bitfactory.ae";
    const mailOptions = {
      from:
        `Bitfactory Admin <${process.env.SMTP_FROM}>` ||
        "noreply@bitfactory.com",
      replyTo: REPLY_TO_EMAILS,
      to: email,
      cc: ccList,
      subject: `Invoice ${invoiceNumber} - BitFactory`,
      html: htmlContent,
      attachments: [
        {
          filename: `Invoice_${invoiceNumber}.pdf`,
          content: pdfBuffer,
          contentType: "application/pdf",
        },
      ],
    };

    await transporter.sendMail(mailOptions);
    return { success: true };
  } catch (error) {
    console.error("Error sending invoice email with PDF:", error);
    return { success: false, error };
  }
};

/**
 * Generate PDF from HTML content
 * Uses Puppeteer for server-side rendering
 */
export const launchPdfBrowser = async () => {
  // 🔑 Required for PDFs (typings are wrong, runtime is correct)
  // await (chromium as unknown as { fonts: () => Promise<void> }).fonts();
  // Imported here, not at the top: they take a few hundred ms to load, and
  // most routes that import this file (sign-in included) never make a PDF.
  if (process.env.NODE_ENV === "production") {
    const [{ default: puppeteerCore }, { default: chromium }] =
      await Promise.all([
        import("puppeteer-core"),
        import("@sparticuz/chromium-min"),
      ]);
    // The pack must match the installed @sparticuz/chromium-min version: an
    // older Chromium crashes under this puppeteer-core as soon as a page is
    // opened in a new browser context (Target.createTarget: Target closed).
    return puppeteerCore.launch({
      headless: "shell",
      args: puppeteerCore.defaultArgs({
        args: chromium.args,
        headless: "shell",
      }),
      executablePath: await chromium.executablePath(
        `https://github.com/Sparticuz/chromium/releases/download/v143.0.4/chromium-v143.0.4-pack.x64.tar`,
      ),
    });
  }
  const { default: puppeteer } = await import("puppeteer");
  return puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
};

export type PdfBrowser = Awaited<ReturnType<typeof launchPdfBrowser>>;

/**
 * Print one of our own app pages to an A4 PDF. The page is loaded with the
 * given cookies and must set body[data-snapshot-ready="true"] once it has
 * finished loading. `contentWidth` is the page's layout width in CSS px; the
 * PDF is scaled so it fits the A4 width.
 *
 * Pass `browser` to reuse one browser across several PDFs (the caller closes
 * it), one PDF at a time. Pages share the default context: Vercel's Chromium
 * runs with --single-process, which crashes on a new browser context
 * (Target.createTarget: Target closed). The cookies are removed again after
 * each PDF so they never carry over to the next page.
 */
export const generatePDFFromUrl = async (
  url: string,
  cookies: { name: string; value: string }[],
  contentWidth: number,
  browser?: PdfBrowser,
  /** Printed at the bottom of every page (Chrome's pageNumber/totalPages
   * classes work in it). Not affected by `scale`, so set its font size. */
  footerTemplate?: string,
): Promise<Buffer> => {
  const ownBrowser = browser ? null : await launchPdfBrowser();
  let page: Awaited<ReturnType<PdfBrowser["newPage"]>> | null = null;
  try {
    page = await (browser ?? ownBrowser!).newPage();
    await page.setViewport({ width: contentWidth, height: 900 });
    await page.setCookie(...cookies.map((c) => ({ ...c, url })));
    await page.goto(url, { waitUntil: "networkidle0", timeout: 60_000 });
    await page.waitForSelector('body[data-snapshot-ready="true"]', {
      timeout: 60_000,
    });
    await page.emulateMediaType("screen");

    // A4 is 8.27in wide; 0.3in margins each side leave 7.67in = 736px at
    // 96dpi for the content.
    const scale = Math.min(1, 736 / contentWidth);
    const pdfBuffer = await page.pdf({
      format: "A4",
      scale,
      margin: {
        top: "0.3in",
        right: "0.3in",
        bottom: footerTemplate ? "0.55in" : "0.3in",
        left: "0.3in",
      },
      printBackground: true,
      ...(footerTemplate
        ? {
            displayHeaderFooter: true,
            headerTemplate: "<span></span>",
            footerTemplate,
          }
        : {}),
    });
    return Buffer.from(pdfBuffer);
  } finally {
    await page
      ?.deleteCookie(...cookies.map((c) => ({ name: c.name, url })))
      .catch(() => {});
    await page?.close().catch(() => {});
    await ownBrowser?.close();
  }
};

export const generatePDFFromHTML = async (
  htmlContent: string,
): Promise<Buffer> => {
  try {
    const browser = await launchPdfBrowser();

    const page = await browser.newPage();
    await page.setContent(htmlContent, { waitUntil: "networkidle0" });
    const pdfBuffer = await page.pdf({
      format: "A4",
      margin: { top: "0.4in", right: "0.4in", bottom: "0.4in", left: "0.4in" },
      printBackground: true,
    });

    await browser.close();
    return pdfBuffer as Buffer;
  } catch (error) {
    console.error("Error generating PDF:", error);
    throw error;
  }
};

const PRODUCT_NAME_LABEL = "Hosting & Colocation Charges";

const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Payment option "Details" text is admin-entered free text (e.g. bank
 * details, or a payment-document link pasted on its own line). Escapes it,
 * then turns any http(s) URL back into a clickable link, so a pasted link
 * opens instead of sitting there as inert text.
 */
const linkifyPaymentDetails = (value: string): string =>
  value
    .split(/(https?:\/\/[^\s<]+)/g)
    .map((part, i) =>
      i % 2 === 1
        ? `<a href="${escapeHtml(part)}" target="_blank" rel="noopener noreferrer">${escapeHtml(part)}</a>`
        : escapeHtml(part),
    )
    .join("");

export interface InvoicePdfLineItem {
  model: string;
  quantity: number;
  unitPrice: number | string;
  totalPrice: number | string;
  lineItemType?: "HARDWARE" | "HOSTING_COLOCATION" | "REPAIR" | "DISCOUNT";
  hardwareId?: string | null;
  // HOSTING_COLOCATION rows on Hardware Sales invoices: the month billed.
  billingMonth?: Date | string | null;
  // DISCOUNT rows sit under the row whose id they reference; their prices
  // are stored negative.
  id?: string;
  parentLineItemId?: string | null;
}

/** Extra details shown on Hardware Repair invoice PDFs and emails. */
export interface RepairInvoiceDetails {
  miner: {
    serialNumber: string | null;
    name: string;
    model: string | null;
    location: string | null;
  };
  subtotal: number | string;
  discount: number | string;
}

/** Repair invoice details from an invoice loaded with REPAIR_MINER_SELECT. */
export const repairDetailsFromInvoice = (invoice: {
  invoiceType: string;
  unitPrice: unknown;
  discountAmount: unknown;
  miner: {
    serialNumber: string | null;
    name: string;
    hardware: { model: string } | null;
    space: { name: string; location: string } | null;
  } | null;
}): RepairInvoiceDetails | null =>
  invoice.invoiceType === "HARDWARE_REPAIR" && invoice.miner
    ? {
        miner: {
          serialNumber: invoice.miner.serialNumber,
          name: invoice.miner.name,
          model: invoice.miner.hardware?.model ?? null,
          location: invoice.miner.space
            ? `${invoice.miner.space.name} (${invoice.miner.space.location})`
            : null,
        },
        // Repair invoices store the line-item subtotal in unitPrice.
        subtotal: Number(invoice.unitPrice),
        discount: Number(invoice.discountAmount),
      }
    : null;

// Hardware rows are always listed above Hosting & Colocation rows on the
// invoice PDF, regardless of the order they were stored/passed in; hosting
// rows are grouped by model and ordered by month.
const sortPdfLineItems = (items: InvoicePdfLineItem[]): InvoicePdfLineItem[] =>
  sortInvoiceLineItems(items);

// Discount rows and the Subtotal / Discounts summary. PDF styling comes from
// invoice-pdf.html classes; the email gets inline styles, since mail clients
// apply <style> rules unevenly.
const DISCOUNT_GREEN = "#2e7d32";
const DISCOUNT_ROW_STYLE = `color: ${DISCOUNT_GREEN}; background-color: #f1f8f4;`;
const DISCOUNT_LABEL_STYLE = "padding-left: 28px; font-style: italic;";

const isDiscountItem = (item: InvoicePdfLineItem) =>
  item.lineItemType === "DISCOUNT";

const discountAmount = (item: InvoicePdfLineItem) =>
  Math.abs(Number(item.totalPrice));

const buildProductRowsHtml = (
  totalMiners: number,
  unitPrice: number | string,
  totalAmount: number | string,
  hardwareModel?: string | null,
  lineItems?: InvoicePdfLineItem[] | null,
  invoiceType?: string | null,
  target: "pdf" | "email" = "pdf",
): string => {
  const rows: InvoicePdfLineItem[] =
    lineItems && lineItems.length > 0
      ? sortPdfLineItems(lineItems)
      : [
          {
            model: hardwareModel || "",
            quantity: totalMiners,
            unitPrice: Number(unitPrice),
            totalPrice: Number(totalAmount),
          },
        ];

  // Hardware Sales: Product Name = the model itself, no Machine Name column.
  // Hardware Repair: the same 4 columns (Description | Qty | Rate | Amount).
  const fourColumns =
    invoiceType === "HARDWARE_SALES" || invoiceType === "HARDWARE_REPAIR";

  const discountRowHtml = (row: InvoicePdfLineItem) => {
    const rowAttrs =
      target === "pdf"
        ? 'class="discount-row"'
        : `class="discount-row" style="${DISCOUNT_ROW_STYLE}"`;
    const labelAttrs =
      target === "pdf"
        ? 'class="discount-label"'
        : `class="discount-label" style="${DISCOUNT_LABEL_STYLE}"`;
    // On the hosting layout the label spans Product + Model.
    const span = fourColumns ? "" : ' colspan="2"';
    return `        <tr ${rowAttrs}>
          <td${span} ${labelAttrs}>&#8627; ${escapeHtml(row.model)}</td>
          <td class="text-right"></td>
          <td class="text-right"></td>
          <td class="text-right">&minus; ${formatCurrency(discountAmount(row))}</td>
        </tr>`;
  };

  return rows
    .map((row) => {
      if (isDiscountItem(row)) return discountRowHtml(row);
      const productCell = fourColumns
        ? ""
        : `
          <td>${PRODUCT_NAME_LABEL}</td>`;
      return `        <tr>${productCell}
          <td>${escapeHtml(row.model)}</td>
          <td class="text-right">${row.quantity}</td>
          <td class="text-right">${formatCurrency(Number(row.unitPrice))}</td>
          <td class="text-right">${formatCurrency(Number(row.totalPrice))}</td>
        </tr>`;
    })
    .join("\n");
};

/**
 * Subtotal and Discounts rows shown above the total when an invoice has
 * discount line items; empty otherwise. Built in code because the template
 * engine can't nest {{#if}} inside the per-layout total rows.
 */
const buildDiscountSummaryRowsHtml = (
  lineItems: InvoicePdfLineItem[] | null | undefined,
  invoiceType: string | null | undefined,
  target: "pdf" | "email" = "pdf",
): string => {
  const items = lineItems || [];
  const discounts = items.filter(isDiscountItem);
  if (discounts.length === 0) return "";

  const subtotal = items
    .filter((item) => !isDiscountItem(item))
    .reduce((sum, item) => sum + Number(item.totalPrice), 0);
  const discountTotal = discounts.reduce(
    (sum, item) => sum + discountAmount(item),
    0,
  );
  const span = invoiceType === "HARDWARE_SALES" ? 3 : 4;
  const discountStyle =
    target === "email" ? ` style="color: ${DISCOUNT_GREEN};"` : "";

  return `        <tr class="summary-row">
          <td colspan="${span}">Subtotal</td>
          <td class="text-right">${formatCurrency(subtotal)}</td>
        </tr>
        <tr class="summary-row summary-discount"${discountStyle}>
          <td colspan="${span}">Discounts</td>
          <td class="text-right">&minus; ${formatCurrency(discountTotal)}</td>
        </tr>`;
};

// Full line-items breakdown table for the invoice notification email body -
// shows each hardware/hosting row separately instead of collapsing them
// into a single "Total Miners x average Unit Price" line, which misrepresents
// the numbers whenever a hosting & colocation charge is mixed in.
const buildLineItemsTableHtml = (
  totalMiners: number,
  unitPrice: number | string,
  totalAmount: number | string,
  hardwareModel: string | null | undefined,
  lineItems: InvoicePdfLineItem[] | null | undefined,
  invoiceType: string | null | undefined,
  repair?: RepairInvoiceDetails | null,
): string => {
  const rows = buildProductRowsHtml(
    totalMiners,
    unitPrice,
    totalAmount,
    hardwareModel,
    lineItems,
    invoiceType,
    "email",
  );

  if (invoiceType === "HARDWARE_REPAIR" && repair) {
    return `${buildRepairMinerRowsHtml(repair, "email")}
    <table class="line-items-table">
      <thead><tr>
          <th>Description</th>
          <th class="text-right">Qty</th>
          <th class="text-right">Rate</th>
          <th class="text-right">Amount</th>
        </tr></thead>
      <tbody>
${rows}
${buildRepairTotalRowsHtml(repair, totalAmount, "email")}
      </tbody>
    </table>`;
  }

  const header =
    invoiceType === "HARDWARE_SALES"
      ? `<tr>
          <th>Model</th>
          <th class="text-right">Qty</th>
          <th class="text-right">Unit Price</th>
          <th class="text-right">Total</th>
        </tr>`
      : `<tr>
          <th>Product</th>
          <th>Model</th>
          <th class="text-right">Qty</th>
          <th class="text-right">Unit Price</th>
          <th class="text-right">Total</th>
        </tr>`;

  // With discounts, close the table with Subtotal / Discounts / Total so the
  // net figure is next to the rows it comes from.
  const summaryRows = buildDiscountSummaryRowsHtml(
    lineItems,
    invoiceType,
    "email",
  );
  const totalRow = summaryRows
    ? `
        <tr class="total-row" style="font-weight: bold;">
          <td colspan="${invoiceType === "HARDWARE_SALES" ? 3 : 4}">Total</td>
          <td class="text-right">${formatCurrency(Number(totalAmount))}</td>
        </tr>`
    : "";

  return `<table class="line-items-table">
      <thead>${header}</thead>
      <tbody>
${rows}
${summaryRows}${totalRow}
      </tbody>
    </table>`;
};

// ---- Hardware Repair layout -------------------------------------------
// Repair invoices swap the shared products table for their own (Description
// | Qty | Rate | Amount + Subtotal / Discount / Total) and add a Miner block.
// This is done in code, leaving the invoice-pdf.html template - and so the
// Hosting / Hardware Sales output - untouched.

const MINER_FIELDS = (repair: RepairInvoiceDetails) => [
  ["SERIAL NO.", repair.miner.serialNumber || "—"],
  ["MINER NAME", repair.miner.name],
  ["MODEL", repair.miner.model || "—"],
  ["LOCATION", repair.miner.location || "—"],
];

const buildRepairMinerRowsHtml = (
  repair: RepairInvoiceDetails,
  target: "pdf" | "email",
): string => {
  const fields = MINER_FIELDS(repair);
  if (target === "email") {
    return `<div style="margin-bottom: 12px;">
${fields
  .map(
    ([label, value]) => `      <div class="row">
        <span class="label">${label.charAt(0)}${label.slice(1).toLowerCase()}:</span>
        <span class="value">${escapeHtml(value)}</span>
      </div>`,
  )
  .join("\n")}
    </div>`;
  }
  // PDF: plain info rows, appended to the invoice's own info box.
  return fields
    .map(
      ([label, value]) => `      <div class="info-row">
        <span class="info-label">${label}</span>
        <span class="info-value">${escapeHtml(value)}</span>
      </div>`,
    )
    .join("\n");
};

const buildRepairTotalRowsHtml = (
  repair: RepairInvoiceDetails,
  totalAmount: number | string,
  target: "pdf" | "email",
): string => {
  const discount = Number(repair.discount);
  // Label spans Description | Qty | Rate; the amount sits under Amount.
  const cell = 'colspan="3"';
  // The email's own "Total Amount Due" summary follows the table.
  const totalLabel = target === "pdf" ? "Total Amount" : "Total";
  const rows = [
    `        <tr class="subtotal-row">
          <td ${cell}>Subtotal</td>
          <td class="text-right">${formatCurrency(Number(repair.subtotal))}</td>
        </tr>`,
  ];
  if (discount > 0) {
    rows.push(`        <tr class="discount-row">
          <td ${cell}>Discount</td>
          <td class="text-right">- ${formatCurrency(discount)}</td>
        </tr>`);
  }
  rows.push(`        <tr class="total-row" style="font-weight: bold;">
          <td ${cell}>${totalLabel}</td>
          <td class="text-right">${formatCurrency(Number(totalAmount))}</td>
        </tr>`);
  return rows.join("\n");
};

const PRODUCTS_TABLE_REGEX = /<table class="products-table">[\s\S]*?<\/table>/;
// The info box's closing tag, right before the products table.
const INFO_BOX_END_REGEX = /(\s*<\/div>\s*<!-- Products Table -->)/;

/**
 * Repair PDF layout: miner fields appended to the invoice info box, and the
 * products table swapped for Description | Qty | Rate | Amount with
 * Subtotal / Discount / Total. Payment instructions and contacts are on
 * page 2 of the template for every invoice type.
 */
const applyRepairPdfLayout = (
  template: string,
  repair: RepairInvoiceDetails,
  productRowsHtml: string,
  totalAmount: number | string,
): string => {
  for (const [regex, what] of [
    [PRODUCTS_TABLE_REGEX, "products table"],
    [INFO_BOX_END_REGEX, "info box end"],
  ] as const) {
    if (!regex.test(template)) {
      throw new Error(`invoice-pdf.html: ${what} not found`);
    }
  }

  const minerRows = buildRepairMinerRowsHtml(repair, "pdf");
  const repairTable = `<table class="products-table">
      <thead>
        <tr>
          <th>DESCRIPTION</th>
          <th class="text-right">QTY</th>
          <th class="text-right">RATE (USD)</th>
          <th class="text-right">AMOUNT (USD)</th>
        </tr>
      </thead>
      <tbody>
${productRowsHtml}
${buildRepairTotalRowsHtml(repair, totalAmount, "pdf")}
      </tbody>
    </table>`;

  // Function replacements so "$" in the HTML is never treated as a pattern.
  return template
    .replace(INFO_BOX_END_REGEX, (closing) => `\n${minerRows}${closing}`)
    .replace(PRODUCTS_TABLE_REGEX, () => repairTable);
};

interface FooterSectionData {
  companyName?: string | null;
  companyLegalName?: string | null;
  companyLocation?: string | null;
  billingInquiriesEmail?: string | null;
  billingInquiriesWhatsApp?: string | null;
  supportEmail?: string | null;
  supportWhatsApp?: string | null;
}

// Pre-rendered as a single HTML fragment (rather than left as template
// {{#if}} tags) and dropped in via a plain {{footerSection}} variable - the
// template's regex-based {{#if}} engine doesn't support nested
// conditionals, and this block has four of its own.
const buildFooterSectionHtml = (footer: FooterSectionData): string => {
  const billingEmailRow = footer.billingInquiriesEmail
    ? `<div class="footer-contact-item">Email: <a href="mailto:${escapeHtml(footer.billingInquiriesEmail)}">${escapeHtml(footer.billingInquiriesEmail)}</a></div>`
    : "";
  const billingWhatsAppRow = footer.billingInquiriesWhatsApp
    ? `<div class="footer-contact-item">WhatsApp: ${escapeHtml(footer.billingInquiriesWhatsApp)}</div>`
    : "";
  const supportEmailRow = footer.supportEmail
    ? `<div class="footer-contact-item">Email: <a href="mailto:${escapeHtml(footer.supportEmail)}">${escapeHtml(footer.supportEmail)}</a></div>`
    : "";
  const supportWhatsAppRow = footer.supportWhatsApp
    ? `<div class="footer-contact-item">WhatsApp: ${escapeHtml(footer.supportWhatsApp)}</div>`
    : "";

  return `    <div class="footer-section">
      <div class="footer-contact">
        <div class="footer-contact-title">Direct all Billing Inquiries:</div>
        ${billingEmailRow}
        ${billingWhatsAppRow}
      </div>
      <div class="footer-branding">
        <div class="footer-branding-text">${escapeHtml(footer.companyName || "")}</div>
        <div class="footer-company">${escapeHtml(footer.companyLegalName || "")}</div>
        <div class="footer-company-address">${escapeHtml(footer.companyLocation || "")}</div>
      </div>
      <div class="footer-contact2">
        <div class="footer-contact-title">Direct all Support Inquiries:</div>
        ${supportEmailRow}
        ${supportWhatsAppRow}
      </div>
    </div>`;
};

/**
 * Generate invoice PDF from template
 */
export const generateInvoicePDF = async (
  invoiceNumber: string,
  customerName: string,
  customerEmail: string,
  totalAmount: number | string,
  issuedDate: Date,
  dueDate: Date,
  totalMiners: number,
  unitPrice: number | string,
  invoiceId: string,
  generatedDate: Date,
  cryptoPaymentUrl?: string | null,
  hardwareModel?: string | null,
  billingMonth?: Date | null,
  invoiceStatus?: string | null,
  paidDate?: Date | null,
  lineItems?: InvoicePdfLineItem[] | null,
  invoiceType?: string | null,
  machineHostingLocationOverride?: string[] | null,
  repair?: RepairInvoiceDetails | null,
): Promise<Buffer> => {
  try {
    // Load PDF template
    const pdfTemplatePath = join(
      process.cwd(),
      "src/lib/email-templates/invoice-pdf.html",
    );
    const baseTemplate = readFileSync(pdfTemplatePath, "utf-8");
    const pdfTemplate =
      invoiceType === "HARDWARE_REPAIR" && repair
        ? applyRepairPdfLayout(
            baseTemplate,
            repair,
            buildProductRowsHtml(
              totalMiners,
              unitPrice,
              totalAmount,
              hardwareModel,
              lineItems,
              invoiceType,
            ),
            totalAmount,
          )
        : baseTemplate;

    // Fetch PaymentDetails from database for dynamic configuration
    let paymentDetails = null;
    try {
      const { prisma } = await import("./prisma");
      paymentDetails = await prisma.paymentDetails.findFirst();
    } catch (dbError) {
      console.warn("Could not fetch PaymentDetails from database:", dbError);
      // Continue with null paymentDetails - template will use conditional rendering
    }

    const normalizedStatus = (invoiceStatus || "ISSUED").toUpperCase();
    const isPaid = normalizedStatus === "PAID";
    const paymentStatusLabel = isPaid ? "PAID" : "UNPAID";
    const paymentStatusTone = isPaid ? "paid" : "unpaid";

    let paidPastDueLabel = "N/A";
    let paidPastDueTone = "neutral";

    if (isPaid && paidDate) {
      const daysPastDue = Math.ceil(
        (new Date(paidDate).getTime() - new Date(dueDate).getTime()) /
          (1000 * 60 * 60 * 24),
      );

      if (daysPastDue > 0) {
        paidPastDueLabel = `${daysPastDue} day${daysPastDue === 1 ? "" : "s"} late`;
        paidPastDueTone = "late";
      } else if (daysPastDue === 0) {
        paidPastDueLabel = "On time";
        paidPastDueTone = "ontime";
      } else {
        const daysEarly = Math.abs(daysPastDue);
        paidPastDueLabel = `${daysEarly} day${daysEarly === 1 ? "" : "s"} early`;
        paidPastDueTone = "ontime";
      }
    }

    // Every invoice PDF has a second page with the payment instructions and
    // contact details; Hardware Sales invoices add Terms & Conditions there.
    const isHardwareSales = invoiceType === "HARDWARE_SALES";
    const footerSectionHtml = buildFooterSectionHtml({
      companyName: paymentDetails?.companyName,
      companyLegalName: paymentDetails?.companyLegalName,
      companyLocation: paymentDetails?.companyLocation,
      billingInquiriesEmail: paymentDetails?.billingInquiriesEmail,
      billingInquiriesWhatsApp: paymentDetails?.billingInquiriesWhatsApp,
      supportEmail: paymentDetails?.supportEmail,
      supportWhatsApp: paymentDetails?.supportWhatsApp,
    });

    // Render PDF template with invoice data and payment details
    const pdfData: Record<
      string,
      string | number | null | undefined | boolean
    > = {
      invoiceNumber,
      customerName,
      customerEmail,
      status: "ISSUED",
      statusLower: "issued",
      issuedDate: formatDate(issuedDate),
      dueDate: formatDate(dueDate),
      totalMiners,
      unitPrice: formatCurrency(Number(unitPrice)),
      totalAmount: formatCurrency(Number(totalAmount)),
      productRows: buildProductRowsHtml(
        totalMiners,
        unitPrice,
        totalAmount,
        hardwareModel,
        lineItems,
        invoiceType,
      ),
      discountSummaryRows: buildDiscountSummaryRowsHtml(lineItems, invoiceType),
      isHardwareSales,
      footerSection: footerSectionHtml,
      invoiceId,
      generatedDate: formatDate(generatedDate),
      cryptoPaymentUrl: cryptoPaymentUrl || "",
      hasCryptoPayment: !!cryptoPaymentUrl,
      hardwareModel: hardwareModel || "",
      paymentStatusLabel,
      paymentStatusTone,
      paidPastDueLabel,
      paidPastDueTone,
      // Hosting invoices carry one billing month on the invoice; Hardware
      // Sales invoices carry them per hosting line item (shown as a range).
      billingMonth: billingMonth
        ? formatBillingMonthLong(billingMonth)
        : formatBillingMonthRange(
            (lineItems || [])
              .filter((li) => li.lineItemType === "HOSTING_COLOCATION")
              .map((li) => li.billingMonth),
          ) || "N/A",
      // Add PaymentDetails if available - include all fields as-is
      ...(paymentDetails
        ? {
            companyName: paymentDetails.companyName,
            companyLegalName: paymentDetails.companyLegalName,
            companyLocation: paymentDetails.companyLocation,
            machineHostingLocation: paymentDetails.machineHostingLocation,
            logoBase64: paymentDetails.logoBase64,
            billingInquiriesEmail: paymentDetails.billingInquiriesEmail,
            billingInquiriesWhatsApp: paymentDetails.billingInquiriesWhatsApp,
            supportEmail: paymentDetails.supportEmail,
            supportWhatsApp: paymentDetails.supportWhatsApp,
            paymentOption1Title: paymentDetails.paymentOption1Title,
            paymentOption1Details: linkifyPaymentDetails(
              paymentDetails.paymentOption1Details,
            ),
            paymentOption2Title: paymentDetails.paymentOption2Title,
            paymentOption2Details: linkifyPaymentDetails(
              paymentDetails.paymentOption2Details,
            ),
            paymentOption3Title: paymentDetails.paymentOption3Title,
            paymentOption3Details: linkifyPaymentDetails(
              paymentDetails.paymentOption3Details,
            ),
            paymentOption4Title: paymentDetails.paymentOption4Title,
            paymentOption4Details: linkifyPaymentDetails(
              paymentDetails.paymentOption4Details,
            ),
            paymentOption5Title: paymentDetails.paymentOption5Title,
            paymentOption5Details: linkifyPaymentDetails(
              paymentDetails.paymentOption5Details,
            ),
          }
        : {}),
      // Per-invoice override wins over the global PaymentDetails default
      ...(machineHostingLocationOverride &&
      machineHostingLocationOverride.length > 0
        ? { machineHostingLocation: machineHostingLocationOverride.join(", ") }
        : {}),
    };

    console.log(
      "[PDF] PaymentDetails loaded:",
      paymentDetails
        ? {
            companyName: paymentDetails.companyName,
            paymentOption1Title: paymentDetails.paymentOption1Title,
            paymentOption2Title: paymentDetails.paymentOption2Title,
            paymentOption3Title: paymentDetails.paymentOption3Title,
          }
        : "none",
    );

    console.log("[PDF] Crypto payment data:", {
      cryptoPaymentUrl,
      hasCryptoPayment: !!cryptoPaymentUrl,
      urlType: typeof cryptoPaymentUrl,
    });

    const htmlContent = renderInvoiceTemplate(pdfTemplate, pdfData);
    console.log("[PDF] Template rendered successfully, generating PDF...");

    const pdfBuffer = await generatePDFFromHTML(htmlContent);
    console.log(
      "[PDF] PDF generated successfully, size:",
      pdfBuffer.length,
      "bytes",
    );

    return pdfBuffer;
  } catch (error) {
    console.error("Error generating invoice PDF:", error);
    throw error;
  }
};

export interface MemoPdfData {
  memoNumber: string;
  customerName: string;
  customerEmail: string;
  category: "HOSTING" | "HARDWARE";
  amount: number;
  reason: string;
  issuedDate: Date;
  invoiceNumber?: string | null;
  // Voided memos get a VOIDED banner and the void reason.
  voided?: boolean;
  voidReason?: string | null;
}

/**
 * Generate a memo PDF from its own dedicated template (not the invoice
 * template - a memo is a single amount + reason, not a line-itemized bill).
 * A positive amount increases the customer's balance (debits our revenue,
 * titled "DEBIT MEMO"); a negative amount decreases it (credits our revenue
 * back, titled "CREDIT MEMO").
 */
export const generateMemoPDF = async (data: MemoPdfData): Promise<Buffer> => {
  const templatePath = join(
    process.cwd(),
    "src/lib/email-templates/memo-pdf.html",
  );
  const template = readFileSync(templatePath, "utf-8");

  let paymentDetails = null;
  try {
    const { prisma } = await import("./prisma");
    paymentDetails = await prisma.paymentDetails.findFirst();
  } catch (dbError) {
    console.warn("Could not fetch PaymentDetails for memo PDF:", dbError);
  }

  const categoryLabel =
    data.category === "HOSTING"
      ? "Hosting & Colocation"
      : "Hardware Procurement";
  const absAmount = Math.abs(data.amount);
  const isDebit = data.amount >= 0;
  const amountTone = isDebit ? "debit" : "credit";
  const amountLabel = isDebit ? "Debit Amount" : "Credit Amount";
  const memoTitleLabel = isDebit ? "DEBIT MEMO" : "CREDIT MEMO";

  const pdfData: Record<string, string | number | null | undefined | boolean> =
    {
      memoNumber: data.memoNumber,
      memoTitleLabel,
      customerName: data.customerName,
      customerEmail: data.customerEmail,
      categoryLabel,
      issuedDate: formatDate(data.issuedDate),
      invoiceNumber: data.invoiceNumber || "",
      hasInvoiceNumber: !!data.invoiceNumber,
      amountFormatted: formatCurrency(absAmount),
      amountLabel,
      amountTone,
      reason: escapeHtml(data.reason),
      voided: !!data.voided,
      voidReason: data.voidReason ? escapeHtml(data.voidReason) : "",
      ...(paymentDetails
        ? {
            companyName: paymentDetails.companyName,
            companyLegalName: paymentDetails.companyLegalName,
            companyLocation: paymentDetails.companyLocation,
            billingInquiriesEmail: paymentDetails.billingInquiriesEmail,
            billingInquiriesWhatsApp: paymentDetails.billingInquiriesWhatsApp,
            supportEmail: paymentDetails.supportEmail,
            supportWhatsApp: paymentDetails.supportWhatsApp,
          }
        : {
            companyName: "BitFactory.AE",
            companyLegalName: "Higgs Computing Limited",
            companyLocation: "Ras Al Khaimah, UAE",
            billingInquiriesEmail: "invoices@bitfactory.ae",
            billingInquiriesWhatsApp: "",
            supportEmail: "support@bitfactory.ae",
            supportWhatsApp: "",
          }),
    };

  const htmlContent = renderInvoiceTemplate(template, pdfData);
  return generatePDFFromHTML(htmlContent);
};

/**
 * Send a customer-facing memo notice with the PDF attached.
 */
export const sendMemoEmail = async (
  email: string,
  customerName: string,
  memoNumber: string,
  amount: number,
  reason: string,
  pdfBuffer: Buffer,
  invoiceNumber?: string | null,
  ccEmails?: string[],
) => {
  const normalizedCcEmails = normalizeCcEmails(ccEmails);
  try {
    const { generateMemoEmailHTML } =
      await import("./email-templates/memo-email");

    const htmlContent = generateMemoEmailHTML(
      customerName,
      memoNumber,
      amount,
      reason,
      invoiceNumber,
    );

    const memoTitleLabel = amount >= 0 ? "Debit Memo" : "Credit Memo";

    const mailOptions = {
      from:
        `Bitfactory Admin <${process.env.SMTP_FROM}>` ||
        "noreply@bitfactory.com",
      replyTo: REPLY_TO_EMAILS,
      to: email,
      cc: normalizedCcEmails.join(","),
      subject: `${memoTitleLabel} ${memoNumber} - BitFactory`,
      html: htmlContent,
      attachments: [
        {
          filename: `${memoTitleLabel.replace(" ", "")}_${memoNumber}.pdf`,
          content: pdfBuffer,
          contentType: "application/pdf",
        },
      ],
    };

    await transporter.sendMail(mailOptions);
    return { success: true as const, ccEmails: normalizedCcEmails };
  } catch (error) {
    console.error("Error sending memo email:", error);
    return { success: false as const, error, ccEmails: normalizedCcEmails };
  }
};

/**
 * Send the customer a PDF snapshot of their wallet overview, with the
 * admin-edited subject and body. `ccEmails` is used exactly as given (the
 * admin picks which of secondary login / RM / invoices inbox to copy).
 */
export const sendWalletSnapshotEmail = async (params: {
  email: string;
  ccEmails: string[];
  subject: string;
  body: string;
  pdfBuffer: Buffer;
  pdfFilename: string;
}) => {
  const ccEmails = Array.from(new Set(params.ccEmails.filter(Boolean)));
  try {
    const { renderWalletSnapshotEmailHTML } =
      await import("./email-templates/wallet-snapshot-email");

    await transporter.sendMail({
      from:
        `Bitfactory Admin <${process.env.SMTP_FROM}>` ||
        "noreply@bitfactory.com",
      replyTo: REPLY_TO_EMAILS,
      to: params.email,
      cc: ccEmails.length > 0 ? ccEmails.join(",") : undefined,
      subject: params.subject,
      html: renderWalletSnapshotEmailHTML(params.body),
      attachments: [
        {
          filename: params.pdfFilename,
          content: params.pdfBuffer,
          contentType: "application/pdf",
        },
      ],
    });
    return { success: true as const, ccEmails };
  } catch (error) {
    console.error("Error sending wallet snapshot email:", error);
    return { success: false as const, error, ccEmails };
  }
};

/**
 * Tell the customer a memo was voided, with the VOIDED memo PDF attached.
 */
export const sendMemoVoidEmail = async (
  email: string,
  customerName: string,
  memoNumber: string,
  amount: number,
  voidReason: string,
  pdfBuffer: Buffer,
  invoiceNumber?: string | null,
  ccEmails?: string[],
) => {
  const normalizedCcEmails = normalizeCcEmails(ccEmails);
  try {
    const { generateMemoVoidEmailHTML } =
      await import("./email-templates/memo-email");

    const htmlContent = generateMemoVoidEmailHTML(
      customerName,
      memoNumber,
      amount,
      voidReason,
      invoiceNumber,
    );

    const memoTitleLabel = amount >= 0 ? "Debit Memo" : "Credit Memo";

    await transporter.sendMail({
      from:
        `Bitfactory Admin <${process.env.SMTP_FROM}>` ||
        "noreply@bitfactory.com",
      replyTo: REPLY_TO_EMAILS,
      to: email,
      cc: normalizedCcEmails.join(","),
      subject: `${memoTitleLabel} ${memoNumber} - Voided - BitFactory`,
      html: htmlContent,
      attachments: [
        {
          filename: `${memoTitleLabel.replace(" ", "")}_${memoNumber}_VOIDED.pdf`,
          content: pdfBuffer,
          contentType: "application/pdf",
        },
      ],
    });
    return { success: true as const, ccEmails: normalizedCcEmails };
  } catch (error) {
    console.error("Error sending memo void email:", error);
    return { success: false as const, error, ccEmails: normalizedCcEmails };
  }
};

// ── Guilds ─────────────────────────────────────────────────────────────────

const sendGuildMail = async (
  to: string | undefined,
  subject: string,
  body: string,
  label: string,
) => {
  if (!to) return { success: false, error: "No recipient" };
  try {
    await transporter.sendMail({
      from:
        `BitFactory Admin <${process.env.SMTP_FROM}>` ||
        "noreply@bitfactory.com",
      to,
      subject,
      html: `${body}<br><p>Best regards,</p><p>The BitFactory Team</p>`,
    });
    return { success: true };
  } catch (error) {
    console.error(`Error sending ${label} email:`, error);
    return { success: false, error };
  }
};

/** To the Guildmaster: their wallet or split change request was received. */
export const sendGuildRequestSubmittedEmail = (
  email: string,
  summary: string,
) =>
  sendGuildMail(
    email,
    "Guild Change Request Received - BitFactory",
    `<h1>Guild Change Request Received</h1>
     <p>We've received your request: ${escapeHtml(summary)}.</p>
     <p>Our team will contact you to confirm it before it takes effect.</p>
     <p><strong>If you did not make this request, please contact our support team immediately.</strong></p>`,
    "guild request submitted",
  );

/** To the Guildmaster: their request was approved or rejected. */
export const sendGuildRequestReviewedEmail = (
  email: string,
  summary: string,
  approved: boolean,
  rejectionReason?: string | null,
) =>
  sendGuildMail(
    email,
    `Guild Change Request ${approved ? "Approved" : "Rejected"} - BitFactory`,
    approved
      ? `<h1>Guild Change Request Approved</h1>
         <p>Your request has been approved: ${escapeHtml(summary)}.</p>
         <p>For security, the next reward distribution waits 24 hours after this change.</p>`
      : `<h1>Guild Change Request Rejected</h1>
         <p>Your request was not approved: ${escapeHtml(summary)}.</p>
         ${rejectionReason ? `<p><strong>Reason:</strong> ${escapeHtml(rejectionReason)}</p>` : ""}`,
    "guild request reviewed",
  );

/**
 * A guild's monthly reward didn't cover its hosting. Goes to the admin inbox
 * (pass no email) and to the Guildmaster.
 */
export const sendGuildShortfallEmail = (params: {
  email?: string;
  guildName: string;
  rewardMonth: string;
  hostingDueUsd: number;
  paidUsd: number;
  shortfallUsd: number;
}) =>
  sendGuildMail(
    params.email ?? process.env.SMTP_USER,
    `⚠️ Guild reward below hosting: ${params.guildName} - BitFactory`,
    `<h1>Reward didn't cover hosting</h1>
     <p>The ${escapeHtml(params.rewardMonth)} reward for <strong>${escapeHtml(params.guildName)}</strong> was less than the hosting it owes.</p>
     <p><strong>Hosting owed:</strong> $${params.hostingDueUsd.toFixed(2)}<br>
        <strong>Paid from the reward:</strong> $${params.paidUsd.toFixed(2)}<br>
        <strong>Still owed:</strong> $${params.shortfallUsd.toFixed(2)}</p>
     <p>The whole reward went toward hosting, so no shares were paid this month. What's still owed is taken first from next month's reward.</p>`,
    "guild shortfall",
  );

/**
 * To each guild member once a month's payout is confirmed: what they were
 * sent (their share plus anything carried in), or why it was carried.
 */
export const sendGuildShareSentEmail = (params: {
  email: string;
  name: string | null;
  guildName: string;
  rewardMonth: string;
  percent: number;
  shareBtc: number;
  paidBtc: number;
  carriedOutBtc: number;
  carryReason: string | null;
  walletAddress: string | null;
  txUrl: string | null;
}) =>
  sendGuildMail(
    params.email,
    `Your ${params.rewardMonth} guild reward - BitFactory`,
    `<h1>${params.paidBtc > 0 ? "Your guild reward has been sent" : "Your guild reward is being carried forward"}</h1>
     <p>Hello ${escapeHtml(params.name || "there")},</p>
     <p>Your ${params.percent}% share of the ${escapeHtml(params.rewardMonth)} reward for <strong>${escapeHtml(params.guildName)}</strong> was ${params.shareBtc.toFixed(8)} BTC.</p>
     ${
       params.paidBtc > 0
         ? `<p><strong>Sent:</strong> ${params.paidBtc.toFixed(8)} BTC<br>
            <strong>To:</strong> ${escapeHtml(maskWalletAddress(params.walletAddress) || "-")}
            ${params.txUrl ? `<br><a href="${escapeHtml(params.txUrl)}">View the transaction</a>` : ""}</p>`
         : ""
     }
     ${
       params.carriedOutBtc > 0
         ? `<p><strong>Carried to next month:</strong> ${params.carriedOutBtc.toFixed(8)} BTC${params.carryReason ? ` (${escapeHtml(params.carryReason)})` : ""}.</p>`
         : ""
     }`,
    "guild share sent",
  );

/**
 * Daily wallet check (cron_wallet_address_check): every subaccount where
 * Luxor's payout address differs from our record. Recipients come ONLY from
 * the WALLET_ALERT_EMAILS env var (set on Vercel) - never from the database,
 * so someone who gets into the app or DB can't silence it. Addresses are
 * masked. Sent while any mismatch is open, so it keeps reminding.
 */
export const sendWalletMismatchAlertEmail = async (params: {
  checkedAt: string;
  checked: number;
  newMismatches: WalletMismatchAlertRow[];
  openMismatches: WalletMismatchAlertRow[];
  errors: WalletMismatchAlertRow[];
  noRecord: WalletMismatchAlertRow[];
}) => {
  const to = (process.env.WALLET_ALERT_EMAILS || "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  if (to.length === 0) {
    console.error(
      "[Wallet Check] WALLET_ALERT_EMAILS is not set - mismatch alert not emailed",
    );
    return { success: false, error: "No recipients" };
  }
  const row = (r: WalletMismatchAlertRow) =>
    `<li><strong>${escapeHtml(r.subaccountName)}</strong>${r.customerName ? ` (${escapeHtml(r.customerName)})` : ""}: our record ${escapeHtml(r.expected ?? "(none)")}, Luxor ${escapeHtml(r.luxor ?? "(none)")}${r.newMismatch ? ' <strong style="color:#c62828;">NEW</strong>' : ""}</li>`;
  const plain = (r: WalletMismatchAlertRow) =>
    `<li>${escapeHtml(r.subaccountName)}${r.error ? `: ${escapeHtml(r.error)}` : ""}</li>`;
  const open = params.openMismatches;

  try {
    await transporter.sendMail({
      from:
        `BitFactory Admin <${process.env.SMTP_FROM}>` ||
        "noreply@bitfactory.com",
      to: to.join(", "),
      subject: `${open.length > 0 ? `⚠️ ${open.length} wallet mismatch(es)` : "Wallet check"}${params.newMismatches.length ? ` (${params.newMismatches.length} new)` : ""} - BitFactory`,
      html: `
        <h1>Client wallet check</h1>
        <p>Ran at ${escapeHtml(params.checkedAt)} over ${params.checked} Luxor subaccount(s), comparing the payout address on Luxor with our record.</p>
        ${
          open.length > 0
            ? `<h3 style="color:#c62828;">Luxor doesn't match our record</h3><ul>${open.map(row).join("")}</ul>
               <p>Review each one in the Wallets module (Mismatch Alerts): either correct Luxor and choose “Luxor has been updated”, or accept Luxor's address. A wallet just approved through a change request shows here until Luxor is updated by hand.</p>`
            : `<p>Every checked subaccount matches our record.</p>`
        }
        ${params.errors.length ? `<h3>Couldn't check</h3><ul>${params.errors.map(plain).join("")}</ul>` : ""}
        ${params.noRecord.length ? `<h3>No wallet record yet</h3><ul>${params.noRecord.map(plain).join("")}</ul>` : ""}
        <br>
        <p>Best regards,</p>
        <p>The BitFactory Team</p>
      `,
    });
    return { success: true };
  } catch (error) {
    console.error("Error sending wallet mismatch alert email:", error);
    return { success: false, error };
  }
};

export interface WalletMismatchAlertRow {
  subaccountName: string;
  customerName: string | null;
  /** Masked. */
  expected: string | null;
  /** Masked. */
  luxor: string | null;
  newMismatch: boolean;
  error?: string;
}

/**
 * Miner down/recovered alert (cron_miner_down_alert, hourly). Recipients
 * come ONLY from MINER_DOWN_ALERT_EMAILS - never the DB, same rule as the
 * wallet mismatch alert. Sends nothing when there's no change this run.
 */
export const sendMinerDownAlertEmail = async (result: {
  newlyDown: {
    minerName: string;
    customerName: string | null;
    pool: string;
    downSince: Date;
  }[];
  recovered: {
    minerName: string;
    customerName: string | null;
    pool: string;
    resolvedAt: Date;
  }[];
}) => {
  const { newlyDown, recovered } = result;
  if (newlyDown.length === 0 && recovered.length === 0) {
    return { success: true, skipped: true };
  }

  const to = (process.env.MINER_DOWN_ALERT_EMAILS || "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  if (to.length === 0) {
    console.error(
      "[Miner Down Alert] MINER_DOWN_ALERT_EMAILS is not set - alert not emailed",
    );
    return { success: false, error: "No recipients" };
  }

  const downRow = (m: (typeof newlyDown)[number]) =>
    `<li><strong>${escapeHtml(m.minerName)}</strong>${m.customerName ? ` (${escapeHtml(m.customerName)})` : ""} - ${escapeHtml(m.pool)}, down since ${escapeHtml(m.downSince.toISOString())}</li>`;
  const recoveredRow = (m: (typeof recovered)[number]) =>
    `<li><strong>${escapeHtml(m.minerName)}</strong>${m.customerName ? ` (${escapeHtml(m.customerName)})` : ""} - ${escapeHtml(m.pool)}, recovered at ${escapeHtml(m.resolvedAt.toISOString())}</li>`;

  try {
    await transporter.sendMail({
      from:
        `BitFactory Admin <${process.env.SMTP_FROM}>` ||
        "noreply@bitfactory.com",
      to: to.join(", "),
      subject: `${newlyDown.length > 0 ? `⚠️ ${newlyDown.length} miner(s) down` : "Miner recovery"} - BitFactory`,
      html: `
        <h1>Miner down/recovery alert</h1>
        ${
          newlyDown.length > 0
            ? `<h3 style="color:#c62828;">Newly down</h3><ul>${newlyDown.map(downRow).join("")}</ul>`
            : ""
        }
        ${
          recovered.length > 0
            ? `<h3 style="color:#2e7d32;">Recovered</h3><ul>${recovered.map(recoveredRow).join("")}</ul>`
            : ""
        }
        <br>
        <p>Best regards,</p>
        <p>The BitFactory Team</p>
      `,
    });
    return { success: true };
  } catch (error) {
    console.error("Error sending miner down alert email:", error);
    return { success: false, error };
  }
};
