import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyJwtToken, generateTokens } from "@/lib/jwt";
import { twoFactorRequirement } from "@/lib/auth/twoFactorPolicy";
import { findLoginById } from "@/lib/auth/loginIdentity";
import { restrictionClaims } from "@/lib/auth/staffAccessServer";
import {
  ACCESS_DENIED_MESSAGES,
  type AccessDeniedCode,
} from "@/lib/auth/staffAccess";

import { loadPermissions } from "@/lib/auth/authorization";

// Runtime config
export const runtime = "nodejs";

/** For hiding pages and buttons only; every API enforces its own permission. */
async function permissionsOf(userId: string): Promise<string[]> {
  try {
    return [...((await loadPermissions(userId))?.permissions ?? [])];
  } catch (error) {
    console.error("Loading permissions failed:", error);
    return []; // fail closed, without ending the session
  }
}

function accessTimeOver(accessUntil: number | undefined): boolean {
  return typeof accessUntil === "number" && Date.now() >= accessUntil * 1000;
}

/** 401 that ends the session, with the staff-access reason. */
function signedOutResponse(code: AccessDeniedCode): NextResponse {
  const response = NextResponse.json(
    { isAuthenticated: false, code, error: ACCESS_DENIED_MESSAGES[code] },
    { status: 401 },
  );
  for (const name of ["token", "refresh_token"]) {
    response.cookies.set(name, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 0,
      path: "/",
      expires: new Date(0),
    });
  }
  return response;
}

export async function GET(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("token")?.value;
    const refreshToken = request.cookies.get("refresh_token")?.value;

    if (!accessToken && !refreshToken) {
      return NextResponse.json({ isAuthenticated: false }, { status: 401 });
    }

    // Try to verify the access token first
    if (accessToken) {
      try {
        const decoded = await verifyJwtToken(accessToken);
        // Staff access rules: a session past its allowed time is over, even
        // if the token itself hasn't expired (the proxy blocks it too).
        if (accessTimeOver(decoded.accessUntil)) {
          return signedOutResponse("OUTSIDE_HOURS");
        }
        // Get user data. `email` is the account's (primary) email;
        // `loginEmail` is the one this session signed in with.
        const login = await prisma.userLogin.findUnique({
          where: { id: decoded.loginId },
          select: {
            email: true,
            user: {
              select: { id: true, email: true, name: true, role: true },
            },
          },
        });

        if (login) {
          return NextResponse.json({
            isAuthenticated: true,
            user: {
              ...login.user,
              loginEmail: login.email,
              permissions: await permissionsOf(login.user.id),
            },
          });
        }
      } catch (error) {
        console.error("Access token verification failed:", error);
        // Fall through to refresh token check
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        // Do not fall through to refresh token if access token is invalid, just return 401
      }
    }

    // If access token is invalid or expired, try refresh token
    if (refreshToken) {
      try {
        const decoded = await verifyJwtToken(refreshToken);
        if (decoded && decoded.type === "refresh") {
          // Get user data - excludes soft-deleted accounts so a deleted
          // user can't keep refreshing into new token pairs indefinitely.
          // A secondary login stops refreshing too if the account stops
          // being a CLIENT one (findLoginById).
          const login = await findLoginById(decoded.loginId);
          const found = login && login.userId === decoded.userId ? login : null;

          // M-1: once 2FA is enforced, a password-only session of a login
          // still without 2FA isn't extended - the next login goes through
          // forced setup. Sessions from a 2FA code or passkey (mfa) are fine.
          const blockedByTwoFactorPolicy =
            !!found &&
            decoded.mfa !== true &&
            twoFactorRequirement(
              found.user.role,
              found.twoFactorAuth?.enabled ?? false,
              new Date(),
              found.email,
            ) === "enforced";

          if (found && !blockedByTwoFactorPolicy) {
            const user = {
              id: found.user.id,
              email: found.user.email,
              name: found.user.name,
              role: found.user.role,
              loginEmail: found.email,
            };
            // Staff access rules, re-checked on every refresh: hours, and
            // whether the session came from the office passkey (dbp) or is
            // still within a passkey exception. Not reported as a block: the
            // app calls this every few minutes, and the session simply ends.
            const restriction = await restrictionClaims(user.id, user.role, {
              viaBuiltInPasskey: decoded.dbp === true,
            });
            if (!restriction.ok) return signedOutResponse(restriction.code);

            // Generate new tokens, keeping how the session was established.
            const { accessToken, refreshToken: newRefreshToken } =
              await generateTokens(
                { userId: user.id, loginId: found.id, role: user.role },
                { mfa: decoded.mfa === true, ...restriction.claims },
              );

            // Create response with new tokens
            const response = NextResponse.json({
              isAuthenticated: true,
              user: { ...user, permissions: await permissionsOf(user.id) },
            });

            // Set new cookies
            response.cookies.set("token", accessToken, {
              httpOnly: true,
              secure: process.env.NODE_ENV === "production",
              sameSite: "strict",
              maxAge: 60 * 60, // 1 hour
              path: "/",
            });

            response.cookies.set("refresh_token", newRefreshToken, {
              httpOnly: true,
              secure: process.env.NODE_ENV === "production",
              sameSite: "strict",
              maxAge: 7 * 24 * 60 * 60, // 7 days
              path: "/",
            });

            return response;
          }
        }
      } catch (error) {
        console.error("Refresh token verification failed:", error);
        // Fall through to clear cookies
      }
    }

    // If both tokens are invalid
    const response = NextResponse.json(
      { isAuthenticated: false },
      { status: 401 },
    );

    // Clear invalid cookies
    ["token", "refresh_token"].forEach((cookieName) => {
      response.cookies.set(cookieName, "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        maxAge: 0,
        path: "/",
        expires: new Date(0),
      });
    });

    return response;
  } catch (error) {
    console.error("Auth check error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
