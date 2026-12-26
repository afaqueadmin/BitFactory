import { after, NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library";
import { generateTokens, verifyPendingTwoFactorToken } from "@/lib/jwt";
import {
  PENDING_2FA_COOKIE,
  clearPendingTwoFactorCookie,
} from "@/lib/auth/sessionCookies";
import {
  clearAuthRateLimitForEmail,
  clearTwoFactorLoginAttempts,
  enforceAuthRateLimit,
  getClientIp,
  recordTwoFactorLoginAttempt,
} from "@/lib/rateLimit";
import { notifySecurityChangeForLogin } from "@/lib/auth/securityAlerts";
import { findLoginByEmail, recordLogin } from "@/lib/auth/loginIdentity";
import { consumeBackupCode } from "@/lib/auth/backupCodes";
import { verifyTotpCode } from "@/lib/auth/totpSecret";
import { isTokenBlacklisted } from "@/lib/auth/tokenBlacklist";
import {
  accessDeniedResponse,
  reportBlock,
  restrictionClaims,
} from "@/lib/auth/staffAccessServer";

/** The login id in the pending-2FA cookie, if it is genuine and unspent. */
async function pendingLogin(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  let loginId: string;
  try {
    ({ loginId } = await verifyPendingTwoFactorToken(token));
  } catch {
    return null;
  }
  // Outside the try: a database error is a 500, not an expired sign-in
  return (await isTokenBlacklisted(token)) ? null : loginId;
}

export async function POST(req: NextRequest) {
  try {
    // Get request body
    const { email, token } = await req.json();
    // For login validation
    if (!email || typeof email !== "string" || !token) {
      return NextResponse.json(
        { error: "Email and token are required" },
        { status: 400 },
      );
    }

    // The limit, the pending token and the account are looked up together to
    // save round trips. Nothing about the last two is revealed, and no code is
    // checked, unless the limit allows the request.
    //
    // H-1: this endpoint is what actually gates a 2FA login, so it caps
    // code/backup-code guessing per account and per IP.
    // C-3: a 2FA/backup code only counts as the *second* factor. Require the
    // pending token /api/login set after a correct password, for this user.
    const pendingToken = req.cookies.get(PENDING_2FA_COOKIE)?.value;
    const [limited, pendingLoginId, login] = await Promise.all([
      enforceAuthRateLimit("2fa_validate", {
        email,
        ip: getClientIp(req.headers),
      }),
      pendingLogin(pendingToken),
      // Excludes deleted accounts: the account may have been deleted after
      // the password step.
      findLoginByEmail(email),
    ]);
    if (limited) return limited;
    if (!pendingLoginId) {
      return NextResponse.json(
        { error: "Your sign-in has expired. Please log in again." },
        { status: 401 },
      );
    }

    // The password was verified for a different login than this email - on
    // another account, or the other login of this same account.
    if (!login || login.id !== pendingLoginId) {
      return NextResponse.json(
        { error: "Your sign-in has expired. Please log in again." },
        { status: 401 },
      );
    }

    if (!login.twoFactorAuth?.enabled) {
      return NextResponse.json(
        { error: "2FA is not enabled for this user" },
        { status: 400 },
      );
    }

    const user = login.user;
    const twoFactorAuth = login.twoFactorAuth;

    if (typeof token !== "string") {
      return NextResponse.json({ error: "Invalid token" }, { status: 400 });
    }

    // N-13: 30 wrong codes in 24 hours locks this step for the account.
    // Staff access rules are read alongside. A refusal is only returned once
    // the code is proven right (below), so it tells a guesser nothing.
    const [daily, restriction] = await Promise.all([
      recordTwoFactorLoginAttempt(login.id),
      restrictionClaims(user.id, user.role, { viaBuiltInPasskey: false }),
    ]);
    if (!daily.allowed) {
      if (daily.justLocked) {
        await notifySecurityChangeForLogin(
          login.id,
          { type: "2FA_LOCKED" },
          req.headers,
        );
      }
      const hours = Math.max(1, Math.ceil(daily.retryAfterSeconds / 3600));
      return NextResponse.json(
        {
          error: `Too many incorrect codes. Two-factor sign-in for this account is locked for up to ${hours} hour${
            hours === 1 ? "" : "s"
          }. You can still sign in with a passkey.`,
          retryAfterSeconds: daily.retryAfterSeconds,
        },
        {
          status: 429,
          headers: { "Retry-After": String(daily.retryAfterSeconds) },
        },
      );
    }

    // Authenticator code first - it's cheap, while a backup-code check costs
    // up to one bcrypt compare per remaining code.
    const totpVerified = verifyTotpCode(twoFactorAuth.secret, token);
    const usedBackupCode =
      !totpVerified &&
      (await consumeBackupCode(login.id, twoFactorAuth.backupCodes, token));

    if (!totpVerified && !usedBackupCode) {
      return NextResponse.json({ error: "Invalid token" }, { status: 400 });
    }

    // Spend the pending token: one password check buys one login. The unique
    // token column makes this atomic, so a replay or a parallel request with
    // the same token fails here.
    try {
      await prisma.tokenBlacklist.create({
        data: {
          token: pendingToken!,
          userId: user.id,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        },
      });
    } catch (error) {
      if (
        error instanceof PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        return NextResponse.json(
          { error: "Your sign-in has expired. Please log in again." },
          { status: 401 },
        );
      }
      throw error;
    }

    if (!restriction.ok) {
      await reportBlock(user, login.id, restriction.code, req.headers);
      const denied = accessDeniedResponse(restriction.code);
      clearPendingTwoFactorCookie(denied);
      return denied;
    }

    // Generate tokens with role
    const { accessToken, refreshToken } = await generateTokens(
      { userId: user.id, loginId: login.id, role: user.role },
      { mfa: true, ...restriction.claims },
    );

    // Determine redirect URL based on role
    let redirectUrl: string;
    switch (user.role) {
      case "ADMIN":
      case "SUPER_ADMIN":
      case "ACCOUNTING":
      case "STAFF":
        redirectUrl = "/adminpanel";
        break;
      case "FRANCHISEE":
        redirectUrl = "/franchise/dashboard";
        break;
      default:
        redirectUrl = "/dashboard";
    }

    // Success also uses up the pending token.
    const response = NextResponse.json({ success: true, redirectUrl });
    clearPendingTwoFactorCookie(response);

    // Bookkeeping the person needn't wait for: it runs after the response.
    const client = {
      ipAddress: req.headers.get("x-forwarded-for") || "unknown",
      userAgent: req.headers.get("user-agent") || "unknown",
    };
    after(async () => {
      const results = await Promise.allSettled([
        // consumeBackupCode already stamped lastUsedAt when it removed a code
        totpVerified
          ? prisma.twoFactorAuth.update({
              where: { loginId: login.id },
              data: { lastUsedAt: new Date() },
            })
          : null,
        recordLogin(
          login.id,
          user.id,
          usedBackupCode ? "2FA_BACKUP_CODE_USED" : "2FA_VERIFICATION_SUCCESS",
          client,
        ),
        clearAuthRateLimitForEmail("2fa_validate", email),
        clearTwoFactorLoginAttempts(login.id),
      ]);
      for (const result of results) {
        if (result.status === "rejected") {
          console.error("2FA sign-in bookkeeping failed:", result.reason);
        }
      }
    });

    // Verified, now set cookies
    response.cookies.set("token", accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 60 * 60, // 1 hour
      path: "/",
    });

    response.cookies.set("refresh_token", refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 7 * 24 * 60 * 60, // 7 days
      path: "/",
    });

    return response;
  } catch (error) {
    console.error("2FA validation error:", error);

    if (error instanceof PrismaClientKnownRequestError) {
      return NextResponse.json(
        { error: "Database error occurred" },
        { status: 500 },
      );
    }

    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
