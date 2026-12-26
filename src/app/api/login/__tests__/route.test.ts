import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const afterTasks = vi.hoisted(() => [] as (() => unknown)[]);
const m = vi.hoisted(() => ({
  compare: vi.fn(),
  limit: vi.fn(),
  clearLimit: vi.fn(),
  findLogin: vi.fn(),
  recordLogin: vi.fn(),
  restriction: vi.fn(),
  reportBlock: vi.fn(),
  requirement: vi.fn(),
  generateTokens: vi.fn(),
  setSession: vi.fn(),
  setPending: vi.fn(),
  setEnrollment: vi.fn(),
}));

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => unknown) => afterTasks.push(task),
}));
vi.mock("bcrypt", () => ({ compare: m.compare }));
vi.mock("@/lib/jwt", () => ({
  generateTokens: m.generateTokens,
  signEnrollmentToken: async () => "enroll",
  signPendingTwoFactorToken: async () => "pending",
}));
vi.mock("@/lib/auth/twoFactorPolicy", () => ({
  twoFactorRequirement: m.requirement,
}));
vi.mock("@/lib/auth/sessionCookies", () => ({
  redirectPathForRole: () => "/dashboard",
  setSessionCookies: m.setSession,
  setPendingTwoFactorCookie: m.setPending,
  setEnrollmentCookie: m.setEnrollment,
}));
vi.mock("@/lib/rateLimit", () => ({
  enforceAuthRateLimit: m.limit,
  clearAuthRateLimitForEmail: m.clearLimit,
  getClientIp: () => "1.2.3.4",
}));
vi.mock("@/lib/auth/loginIdentity", () => ({
  findLoginByEmail: m.findLogin,
  recordLogin: m.recordLogin,
}));
vi.mock("@/lib/auth/staffAccessServer", () => ({
  restrictionClaims: m.restriction,
  reportBlock: m.reportBlock,
  accessDeniedResponse: (code: string) =>
    NextResponse.json({ code }, { status: 403 }),
}));

import { POST } from "../route";

const login = (enabled = false) => ({
  id: "login-1",
  email: "a@b.com",
  password: "hash",
  twoFactorAuth: { enabled },
  user: { id: "user-1", email: "a@b.com", name: "A", role: "CLIENT" },
});

async function post(body: unknown = { email: "a@b.com", password: "pw" }) {
  const response = await POST(
    new NextRequest("http://localhost/api/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );
  return { response, body: await response.json() };
}

const down = () => Promise.reject(new Error("down"));

function expectNothingIssued() {
  for (const set of [m.setSession, m.setPending, m.setEnrollment]) {
    expect(set).not.toHaveBeenCalled();
  }
  expect(m.recordLogin).not.toHaveBeenCalled();
  expect(afterTasks).toHaveLength(0);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  afterTasks.length = 0;
  m.limit.mockResolvedValue(null);
  m.findLogin.mockResolvedValue(login());
  m.compare.mockResolvedValue(true);
  m.restriction.mockResolvedValue({ ok: true, claims: {} });
  m.requirement.mockReturnValue("optional");
  m.recordLogin.mockResolvedValue("session-1");
  m.generateTokens.mockResolvedValue({ accessToken: "A", refreshToken: "R" });
});

describe("refusals", () => {
  it.each([
    {},
    { email: "a@b.com" },
    { email: 1, password: "p" },
    { email: "nope", password: "p" },
  ])("400 for %o", async (body) => {
    expect((await post(body)).response.status).toBe(400);
    expect(m.limit).not.toHaveBeenCalled();
  });

  it("over the limit: 429, and no password is checked", async () => {
    m.limit.mockResolvedValue(NextResponse.json({}, { status: 429 }));

    expect((await post()).response.status).toBe(429);
    expect(m.compare).not.toHaveBeenCalled();
    expectNothingIssued();
  });

  it("unknown email: 401, after the same password work", async () => {
    m.findLogin.mockResolvedValue(null);

    expect((await post()).response.status).toBe(401);
    expect(m.compare).toHaveBeenCalledTimes(1);
    expect(m.restriction).not.toHaveBeenCalled();
    expectNothingIssued();
  });

  it.each([
    ["is allowed", () => {}],
    [
      "is outside hours",
      () => m.restriction.mockResolvedValue({ ok: false, code: "X" }),
    ],
    ["cannot be checked", () => m.restriction.mockImplementation(down)],
  ])("wrong password says nothing when the account %s", async (_l, arrange) => {
    arrange();
    m.compare.mockResolvedValue(false);

    const { response, body } = await post();

    expect(response.status).toBe(401);
    expect(body).toEqual({ error: "Invalid email or password" });
    expect(m.reportBlock).not.toHaveBeenCalled();
    expectNothingIssued();
  });

  it("right password outside hours: 403 and no session", async () => {
    m.restriction.mockResolvedValue({ ok: false, code: "OUTSIDE_HOURS" });

    expect((await post()).response.status).toBe(403);
    expect(m.reportBlock).toHaveBeenCalled();
    expect(m.setSession).not.toHaveBeenCalled();
    expect(m.recordLogin).not.toHaveBeenCalled();
  });

  it("500 when the access rules cannot be read", async () => {
    m.restriction.mockImplementation(down);

    expect((await post()).response.status).toBe(500);
    expect(m.setSession).not.toHaveBeenCalled();
  });
});

describe("a correct password", () => {
  it("signs in, clearing the attempts after the response", async () => {
    const { response, body } = await post();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      sessionId: "session-1",
      redirectUrl: "/dashboard",
    });
    expect(m.setSession).toHaveBeenCalledWith(expect.anything(), "A", "R");
    expect(m.clearLimit).not.toHaveBeenCalled();
    await afterTasks[0]();
    expect(m.clearLimit).toHaveBeenCalledWith("login", "a@b.com");
  });

  it("asks for the 2FA code without creating a session", async () => {
    m.findLogin.mockResolvedValue(login(true));

    expect((await post()).body.requiresTwoFactor).toBe(true);
    expect(m.setPending).toHaveBeenCalled();
    expect(m.setSession).not.toHaveBeenCalled();
    expect(m.recordLogin).not.toHaveBeenCalled();
  });

  it("asks for 2FA setup when it is required", async () => {
    m.requirement.mockReturnValue("enforced");

    expect((await post()).body.requiresTwoFactorSetup).toBe(true);
    expect(m.setEnrollment).toHaveBeenCalled();
    expect(m.setSession).not.toHaveBeenCalled();
  });
});
