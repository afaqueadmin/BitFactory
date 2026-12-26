import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library";

const afterTasks = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
const m = vi.hoisted(() => ({
  spend: vi.fn(),
  lastUsed: vi.fn(),
  generateTokens: vi.fn(),
  verifyPending: vi.fn(),
  blacklisted: vi.fn(),
  findLogin: vi.fn(),
  recordLogin: vi.fn(),
  limit: vi.fn(),
  daily: vi.fn(),
  clearEmail: vi.fn(),
  clearDaily: vi.fn(),
  totp: vi.fn(),
  backup: vi.fn(),
  restriction: vi.fn(),
  reportBlock: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => afterTasks.push(task),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    tokenBlacklist: { create: m.spend },
    twoFactorAuth: { update: m.lastUsed },
  },
}));
vi.mock("@/lib/jwt", () => ({
  generateTokens: m.generateTokens,
  verifyPendingTwoFactorToken: m.verifyPending,
}));
vi.mock("@/lib/auth/tokenBlacklist", () => ({
  isTokenBlacklisted: m.blacklisted,
}));
vi.mock("@/lib/auth/loginIdentity", () => ({
  findLoginByEmail: m.findLogin,
  recordLogin: m.recordLogin,
}));
vi.mock("@/lib/rateLimit", () => ({
  enforceAuthRateLimit: m.limit,
  recordTwoFactorLoginAttempt: m.daily,
  clearAuthRateLimitForEmail: m.clearEmail,
  clearTwoFactorLoginAttempts: m.clearDaily,
  getClientIp: () => "1.2.3.4",
}));
vi.mock("@/lib/auth/totpSecret", () => ({ verifyTotpCode: m.totp }));
vi.mock("@/lib/auth/backupCodes", () => ({ consumeBackupCode: m.backup }));
vi.mock("@/lib/auth/staffAccessServer", () => ({
  restrictionClaims: m.restriction,
  reportBlock: m.reportBlock,
  accessDeniedResponse: (code: string) =>
    NextResponse.json({ code }, { status: 403 }),
}));
vi.mock("@/lib/auth/securityAlerts", () => ({
  notifySecurityChangeForLogin: m.notify,
}));

import { POST } from "../route";

const login = (role = "CLIENT", enabled = true) => ({
  id: "login-1",
  user: { id: "user-1", email: "a@b.com", role },
  twoFactorAuth: { enabled, secret: "s", backupCodes: ["x"] },
});

async function post(
  body: unknown = { email: "a@b.com", token: "123456" },
  cookie: string | null = "pending_2fa=pending",
) {
  const { PENDING_2FA_COOKIE } = await import("@/lib/auth/sessionCookies");
  const response = await POST(
    new NextRequest("http://localhost/api/auth/2fa/validate", {
      method: "POST",
      body: JSON.stringify(body),
      headers: cookie
        ? { cookie: cookie.replace("pending_2fa", PENDING_2FA_COOKIE) }
        : {},
    }),
  );
  return { response, body: await response.json() };
}

const runAfter = async () => {
  for (const task of afterTasks.splice(0)) await task();
};
const down = () => Promise.reject(new Error("down"));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  afterTasks.length = 0;
  m.limit.mockResolvedValue(null);
  m.verifyPending.mockResolvedValue({ loginId: "login-1" });
  m.blacklisted.mockResolvedValue(false);
  m.findLogin.mockResolvedValue(login());
  m.daily.mockResolvedValue({ allowed: true });
  m.restriction.mockResolvedValue({ ok: true, claims: { accessUntil: 5 } });
  m.generateTokens.mockResolvedValue({ accessToken: "A", refreshToken: "R" });
  m.totp.mockReturnValue(true);
  m.backup.mockResolvedValue(false);
  m.spend.mockResolvedValue({});
  m.lastUsed.mockResolvedValue({});
});

/** Nothing that only a proven code may do has happened. */
function expectNoSignIn(response: Response) {
  expect(response.headers.get("set-cookie") ?? "").not.toContain("token=A");
  expect(m.generateTokens).not.toHaveBeenCalled();
  expect(afterTasks).toHaveLength(0);
}

describe("a correct code", () => {
  it("signs in with both cookies and the access claims", async () => {
    const { response, body } = await post();

    expect(response.status).toBe(200);
    expect(body).toEqual({ success: true, redirectUrl: "/dashboard" });
    expect(response.cookies.get("token")?.value).toBe("A");
    expect(response.cookies.get("refresh_token")?.value).toBe("R");
    expect(m.generateTokens).toHaveBeenCalledWith(
      { userId: "user-1", loginId: "login-1", role: "CLIENT" },
      { mfa: true, accessUntil: 5 },
    );
    expect(m.spend).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["SUPER_ADMIN", "/adminpanel"],
    ["STAFF", "/adminpanel"],
    ["FRANCHISEE", "/franchise/dashboard"],
  ])("sends %s to %s", async (role, url) => {
    m.findLogin.mockResolvedValue(login(role));

    expect((await post()).body.redirectUrl).toBe(url);
  });

  it("answers before the bookkeeping, then does all of it", async () => {
    await post();

    for (const task of [
      m.recordLogin,
      m.lastUsed,
      m.clearEmail,
      m.clearDaily,
    ]) {
      expect(task).not.toHaveBeenCalled();
    }
    await runAfter();
    expect(m.recordLogin).toHaveBeenCalledWith(
      "login-1",
      "user-1",
      "2FA_VERIFICATION_SUCCESS",
      { ipAddress: "unknown", userAgent: "unknown" },
    );
    expect(m.lastUsed).toHaveBeenCalled();
    expect(m.clearEmail).toHaveBeenCalledWith("2fa_validate", "a@b.com");
    expect(m.clearDaily).toHaveBeenCalledWith("login-1");
  });

  it("does the rest of the bookkeeping when one part fails", async () => {
    m.lastUsed.mockImplementation(down);

    expect((await post()).response.status).toBe(200);
    await runAfter();

    expect(m.recordLogin).toHaveBeenCalled();
    expect(m.clearDaily).toHaveBeenCalled();
  });

  it("accepts a backup code and records it as one", async () => {
    m.totp.mockReturnValue(false);
    m.backup.mockResolvedValue(true);

    expect((await post()).response.status).toBe(200);
    await runAfter();

    expect(m.recordLogin.mock.calls[0][2]).toBe("2FA_BACKUP_CODE_USED");
    expect(m.lastUsed).not.toHaveBeenCalled();
  });
});

describe("refusals", () => {
  it.each([{ token: "1" }, { email: "a@b.com" }, { email: 5, token: "1" }])(
    "needs an email and a code: %o",
    async (body) => {
      expect((await post(body)).response.status).toBe(400);
      expect(m.limit).not.toHaveBeenCalled();
    },
  );

  it("over the limit: 429, and no code is checked", async () => {
    m.limit.mockResolvedValue(NextResponse.json({}, { status: 429 }));

    const { response } = await post();

    expect(response.status).toBe(429);
    expect(m.totp).not.toHaveBeenCalled();
    expect(m.daily).not.toHaveBeenCalled();
    expectNoSignIn(response);
  });

  it.each([
    ["there is no pending cookie", () => {}, null],
    [
      "the pending token is invalid",
      () => m.verifyPending.mockImplementation(down),
      undefined,
    ],
    [
      "the pending token was used",
      () => m.blacklisted.mockResolvedValue(true),
      undefined,
    ],
    [
      "the email has no login",
      () => m.findLogin.mockResolvedValue(null),
      undefined,
    ],
    [
      "the token is for another login",
      () => m.verifyPending.mockResolvedValue({ loginId: "other" }),
      undefined,
    ],
  ])("401 when %s", async (_label, arrange, cookie) => {
    arrange();

    const { response } = await post(undefined, cookie);

    expect(response.status).toBe(401);
    expect(m.totp).not.toHaveBeenCalled();
    expect(m.daily).not.toHaveBeenCalled();
    expectNoSignIn(response);
  });

  it.each([
    [
      "2FA is off",
      () => m.findLogin.mockResolvedValue(login("CLIENT", false)),
      undefined,
    ],
    ["the code is not text", () => {}, { email: "a@b.com", token: 123456 }],
  ])("400 without counting an attempt when %s", async (_l, arrange, body) => {
    arrange();

    const { response } = await post(body);

    expect(response.status).toBe(400);
    expect(m.daily).not.toHaveBeenCalled();
    expectNoSignIn(response);
  });

  it("wrong code: 400, counted, pending token kept", async () => {
    m.totp.mockReturnValue(false);

    const { response } = await post();

    expect(response.status).toBe(400);
    expect(m.daily).toHaveBeenCalledWith("login-1");
    expect(m.spend).not.toHaveBeenCalled();
    expectNoSignIn(response);
  });

  it.each([
    [true, 1],
    [false, 0],
  ])(
    "daily lock (just locked: %s): no code is checked",
    async (justLocked, alerts) => {
      m.daily.mockResolvedValue({
        allowed: false,
        retryAfterSeconds: 7200,
        justLocked,
      });

      const { response } = await post();

      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe("7200");
      expect(m.notify).toHaveBeenCalledTimes(alerts);
      expect(m.totp).not.toHaveBeenCalled();
      expectNoSignIn(response);
    },
  );

  it("a pending token spent by a parallel request: 401", async () => {
    m.spend.mockRejectedValue(
      new PrismaClientKnownRequestError("dup", {
        code: "P2002",
        clientVersion: "x",
      }),
    );

    const { response } = await post();

    expect(response.status).toBe(401);
    expectNoSignIn(response);
  });

  it("outside working hours: told only after a correct code", async () => {
    m.restriction.mockResolvedValue({ ok: false, code: "OUTSIDE_HOURS" });

    m.totp.mockReturnValueOnce(false);
    expect((await post()).response.status).toBe(400);
    expect(m.reportBlock).not.toHaveBeenCalled();

    const { response } = await post();
    expect(response.status).toBe(403);
    expect(m.spend).toHaveBeenCalledTimes(1);
    expect(m.reportBlock).toHaveBeenCalled();
    expectNoSignIn(response);
  });

  it("500, and no sign-in, when the pending token cannot be spent", async () => {
    m.spend.mockImplementation(down);

    const { response } = await post();

    expect(response.status).toBe(500);
    expectNoSignIn(response);
  });
});
