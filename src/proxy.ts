import { isStaffRole } from "@/lib/auth/staffRoles";
import { loadPermissionsCached } from "@/lib/auth/authorization";
import { canOpenPage, pagePermissions } from "@/lib/auth/pagePermissions";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { JwtPayload, decodeSessionClaims, verifyJwtToken } from "@/lib/jwt";

// Lightweight stand-ins for URLPattern's `{base}` / `{base}/...` matching.
// URLPattern isn't reliably available as a global in Vercel's deployed Edge
// Runtime (it's only a passthrough in next/server, and silently becomes
// undefined there), which crashes middleware at module load for every
// request - so route matching here uses plain string/regex checks instead.
type PathMatcher = { test: (pathname: string) => boolean };

const prefixPattern = (base: string): PathMatcher => ({
  test: (pathname) => pathname === base || pathname.startsWith(`${base}/`),
});

const singleSegmentPattern = (base: string): PathMatcher => ({
  test: (pathname) => new RegExp(`^${base}/[^/]+$`).test(pathname),
});

// Publicly accessible paths (no authentication required)
const publicPaths = new Set([
  "/",
  "/login",
  "/try-simulation", // public simulated-account signup
  "/reset-password", // C-1: forgotten-password link
  "/api/auth/2fa/validate", // Adding 2FA validation endpoint
  "/manifest.json",
  "/sw.js",
  "/offline.html",
  "/BitfactoryLogo.webp",
  "/file.svg",
  "/globe.svg",
  "/logo.webp",
  "/next.svg",
  "/vercel.svg",
  "/window.svg",
  "/favicon.svg",
]);

// /wallet-snapshot/<customerId>: printed to PDF without a session (see the
// public-path check in proxy()). Keep in step with auth-context.tsx.
const isWalletSnapshotPath = (pathname: string) =>
  singleSegmentPattern("/wallet-snapshot").test(pathname);

// CLIENT paths, extracted so FRANCHISEE (who can also act as a client for
// their own personal mining operation, in addition to managing their
// onboarded customers) can reuse the exact same set below.
const clientPaths = [
  "/account-settings",
  "/btc-price-forecast",
  "/btc-price-history",
  "/btc-price-predictor",
  "/clientworkers",
  "/dashboard",
  "/faq",
  "/hashprice-history",
  "/invoices",
  "/luxor",
  "/miners",
  "/payback-analysis",
  "/repair-charges",
  "/security-setting",
  "/support",
  "/transaction",
  "/wallet",
  // Add client-specific public paths if any
];
const clientDynamicPatterns = [
  prefixPattern("/invoices"),
  prefixPattern("/support"),
];

// Guildmember: view-only, so the client pages minus support and anything
// that only exists to change things. Plus /guild for both guild roles.
const guildMemberPaths = [
  "/account-settings",
  "/btc-price-forecast",
  "/btc-price-history",
  "/btc-price-predictor",
  "/clientworkers",
  "/dashboard",
  "/faq",
  "/guild",
  "/hashprice-history",
  "/invoices",
  "/luxor",
  "/miners",
  "/payback-analysis",
  "/repair-charges",
  "/security-setting",
  "/transaction",
  "/wallet",
];

const securePaths = {
  CLIENT: new Set<string>(clientPaths),
  ADMIN: new Set<string>([
    "/admin-profile",
    "/adminpanel",
    "/admin/payback-analysis",
    "/admin/payback-analysis-settings",
    "/admin/payback-analysis-company",
    "/admin/payback-analysis-company-settings",
    "/admin/repair-charges",
    "/admin/monthly-customer-billing",
    "/admin/customer-balance",
    "/accounting/credit-adjustments",
    "/accounting/memos",

    "/external-resource",
    "/customers/overview",
    "/franchisees",
    "/groups",
    "/hardware",
    "/machine",
    "/pools",
    "/security-settings",
    "/audit-log",
    "/settings/payment",
    "/space",
    "/subaccounts",
    "/workers",
    "/braiins-workers",
    "/activity-log",
    "/incentives/payouts",
    "/tickets",
    "/wallets",
    "/wallet-requests",
    "/payment-frequency-requests",
    "/firmware-change-requests",
    "/secondary-login-requests",
    "/hashrate-alerts",
    "/simulated-accounts",
    "/guilds",
    "/guild-requests",
    "/access-rules", // access_rules.view (SUPER_ADMIN only), see pagePermissions
    "/roles", // roles.view (SUPER_ADMIN only)
    // Add admin-specific public paths if any
  ]),
  // Franchisee: their own dashboard/account/customers/miners pages under
  // /franchise/* (a separate, independent portal — not the admin panel and
  // not the shared /customers/overview or /machine admin pages), scoped
  // server-side to the franchisee's own customers/miners — PLUS the full
  // CLIENT page set, since a franchisee can also act as a client for their
  // own personal mining operation.
  FRANCHISEE: new Set<string>([
    "/franchise/dashboard",
    "/franchise/account",
    "/franchise/customers",
    "/franchise/miners",
    "/franchise/incentives",
    "/franchise/support",
    ...clientPaths,
  ]),
  // Simulated accounts see the full client app (with simulated data).
  SIMULATED: new Set<string>(clientPaths),
  // A Guildmaster is a client for the guild's miners, plus the guild page.
  GUILDMASTER: new Set<string>([...clientPaths, "/guild"]),
  GUILDMEMBER: new Set<string>(guildMemberPaths),
}; // Add admin-specific public paths if any

const dynamicPatternsPaths = {
  CLIENT: clientDynamicPatterns,
  ADMIN: [
    prefixPattern("/accounting"),
    prefixPattern("/db-data-management"),
    prefixPattern("/customers"),
    prefixPattern("/groups"),
    singleSegmentPattern("/franchisees"),
    {
      test: (pathname: string) =>
        /^\/franchisees\/[^/]+\/incentives$/.test(pathname),
    },
    prefixPattern("/tickets"),
    singleSegmentPattern("/guilds"),
  ],
  FRANCHISEE: [...clientDynamicPatterns, prefixPattern("/franchise/support")],
  SIMULATED: clientDynamicPatterns,
  GUILDMASTER: clientDynamicPatterns,
  // Invoice detail pages only - no support.
  GUILDMEMBER: [prefixPattern("/invoices")],
};

// Role-based default redirects
const getDefaultPathForRole = (role: string) => {
  switch (role) {
    case "ADMIN":
    case "SUPER_ADMIN":
    case "ACCOUNTING":
    case "STAFF":
      return "/adminpanel";
    case "CLIENT":
    case "SIMULATED":
    case "GUILDMASTER":
    case "GUILDMEMBER":
      return "/dashboard";
    case "FRANCHISEE":
      return "/franchise/dashboard";
    default:
      return "/login";
  }
};

// Check if a path is inside a route group folder like (auth) or (manage)
const isInRouteGroup = (pathname: string, role: keyof typeof securePaths) => {
  return (
    securePaths[role].has(pathname) ||
    dynamicPatternsPaths[role].some((p) => p.test(pathname))
  );
};

// Staff access rules (src/lib/auth/staffAccess.ts): a session token may carry
// `accessUntil`; once it has passed, every API call and page is refused. These
// API paths stay open so sign-in, refresh, sign-out and the access-window
// banner still work.
const ACCESS_CHECK_EXEMPT_API = [
  prefixPattern("/api/login"),
  prefixPattern("/api/auth"),
  prefixPattern("/api/user/access-window"),
];

const accessTimeOver = (accessUntil: number | undefined) =>
  typeof accessUntil === "number" && Date.now() >= accessUntil * 1000;

function clearSessionCookies(response: NextResponse) {
  response.cookies.set("token", "", { maxAge: 0, path: "/" });
  response.cookies.set("refresh_token", "", { maxAge: 0, path: "/" });
}

function accessOverPageResponse(request: NextRequest) {
  const response = NextResponse.redirect(
    new URL("/login?reason=hours", request.url),
  );
  clearSessionCookies(response);
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ✅ Skip all API routes entirely (no JSON parse errors) - except the staff
  // access cutoff. decodeSessionClaims checks only the signature (no DB), so
  // this adds no database query to API calls; the routes still authenticate.
  if (pathname.startsWith("/api/")) {
    const token = request.cookies.get("token")?.value;
    if (token && !ACCESS_CHECK_EXEMPT_API.some((p) => p.test(pathname))) {
      const claims = await decodeSessionClaims(token);
      if (claims && accessTimeOver(claims.accessUntil)) {
        return NextResponse.json(
          {
            error: "Your access time is over. Please sign in again.",
            code: "OUTSIDE_HOURS",
          },
          { status: 403 },
        );
      }
    }
    return NextResponse.next();
  }

  // ✅ Allow public assets, icons, and login page. /wallet-snapshot/* is the
  // bare shell the PDF renderer prints: it holds no data itself, and the
  // wallet APIs it calls require a session or a wallet snapshot ticket.
  if (
    publicPaths.has(pathname) ||
    pathname.startsWith("/icons/") ||
    isWalletSnapshotPath(pathname)
  ) {
    // Prevent logged-in users from visiting /login again
    if (pathname === "/login") {
      const token = request.cookies.get("token")?.value;
      if (token) {
        try {
          const decoded = await verifyJwtToken(token);
          if (decoded.exp && Date.now() <= decoded.exp * 1000) {
            const redirectPath = getDefaultPathForRole(decoded.role);
            return NextResponse.redirect(new URL(redirectPath, request.url));
          }
        } catch (error) {
          console.error("Token verification failed at /login:", error);
        }
      }
    }
    return NextResponse.next();
  }

  try {
    const token = request.cookies.get("token")?.value;
    const refreshToken = request.cookies.get("refresh_token")?.value;

    // No token = unauthenticated user
    if (!token && !refreshToken) {
      return NextResponse.redirect(new URL("/login", request.url));
    }

    // Decode JWT
    let decoded: JwtPayload | null = null;
    if (token) {
      try {
        decoded = await verifyJwtToken(token);
        console.log("✅ Token verified:", decoded);
      } catch (err) {
        console.error("❌ Invalid JWT token:", err);
      }
    }

    // If decoding failed → redirect to login
    if (!decoded) {
      const response = NextResponse.redirect(new URL("/login", request.url));
      response.cookies.set("token", "", { maxAge: 0, path: "/" });
      response.cookies.set("refresh_token", "", { maxAge: 0, path: "/" });
      return response;
    }

    // Staff access rules: the session's allowed time is over.
    if (accessTimeOver(decoded.accessUntil)) {
      return accessOverPageResponse(request);
    }

    // ✅ Role-based access control
    const userRole = decoded.role;

    if (isStaffRole(userRole)) {
      const role = "ADMIN"; // Every staff role shares the ADMIN route set
      // Prevent staff from accessing client routes
      if (!isInRouteGroup(pathname, role)) {
        return NextResponse.redirect(new URL("/adminpanel", request.url));
      }
      // RBAC: the page's permission (src/lib/auth/pagePermissions.ts), with
      // permissions read from the database. Fails closed.
      if (pagePermissions(pathname) !== "always") {
        const loaded = await loadPermissionsCached(decoded.userId).catch(
          (error) => {
            console.error("Loading permissions failed:", error);
            return null;
          },
        );
        if (!canOpenPage(loaded?.permissions, pathname)) {
          return NextResponse.redirect(new URL("/adminpanel", request.url));
        }
      }
    }

    if (userRole === "CLIENT") {
      // Prevent client from accessing admin routes
      if (!isInRouteGroup(pathname, userRole)) {
        return NextResponse.redirect(new URL("/dashboard", request.url));
      }
    }

    if (
      userRole === "SIMULATED" ||
      userRole === "GUILDMASTER" ||
      userRole === "GUILDMEMBER"
    ) {
      if (!isInRouteGroup(pathname, userRole)) {
        return NextResponse.redirect(new URL("/dashboard", request.url));
      }
    }

    if (userRole === "FRANCHISEE") {
      // Prevent franchisee from accessing routes outside their scoped set
      // (including /adminpanel itself, which franchisees should never see)
      if (!isInRouteGroup(pathname, userRole)) {
        return NextResponse.redirect(
          new URL("/franchise/dashboard", request.url),
        );
      }
    }

    // ✅ Allow everything else (user is valid)
    return NextResponse.next();
  } catch (error) {
    console.error("Proxy auth error:", error);
    return NextResponse.redirect(new URL("/login", request.url));
  }
}

// ✅ Apply proxy to all routes except static files
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/auth/2fa/validate).*)",
  ],
};
