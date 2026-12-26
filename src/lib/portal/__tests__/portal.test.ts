import { describe, expect, it } from "vitest";
import { hashrateParts, hostingRunway } from "../format";
import { mergeMiners, selectMiners, summariseFleet } from "../miners";
import { readPortalPrefs } from "../prefs";

const row = (name: string, extra = {}) => ({
  id: name,
  name,
  status: "AUTO",
  hardware: { model: "S21", powerUsage: 3.5 },
  pool: { name: "Luxor" },
  ...extra,
});
const luxor = (name: string, status = "ACTIVE", hashrate = 2e14) => ({
  name,
  status,
  hashrate,
});

describe("hostingRunway", () => {
  it("floors to whole days", () => {
    expect(hostingRunway(100, 30)).toEqual({ kind: "days", days: 3 });
  });
  it("never divides by a zero cost", () => {
    expect(hostingRunway(100, 0)).toEqual({ kind: "no-cost" });
  });
  it("reports an empty or negative balance", () => {
    expect(hostingRunway(0, 30)).toEqual({ kind: "empty" });
    expect(hostingRunway(-5, 30)).toEqual({ kind: "empty" });
  });
});

describe("hashrateParts", () => {
  it("switches unit at 1 PH/s", () => {
    expect(hashrateParts(5.3e15)).toEqual({ value: "5.30", unit: "PH/s" });
    expect(hashrateParts(2e14)).toEqual({ value: "200.00", unit: "TH/s" });
  });
});

describe("mergeMiners", () => {
  it("marks a miner missing from the pool list offline", () => {
    const [a, b] = mergeMiners([row("a"), row("b")], [luxor("a")], null);
    expect(a.state).toBe("online");
    expect(b).toMatchObject({ state: "offline", hashrate: 0 });
  });
  it("matches names despite capitals and spaces", () => {
    const braiinsRow = row("Rig-2", { pool: { name: "Braiins" } });
    const fleet = mergeMiners(
      [row("Rig-1"), braiinsRow],
      [luxor(" rig-1 ")],
      [{ state: "ok", hash_rate_5m: 1, minerName: "RIG-2" }],
    );
    expect(fleet.map((m) => m.state)).toEqual(["online", "online"]);
  });
  it("does not call miners offline when the pool can't be read", () => {
    const [a] = mergeMiners([row("a")], null, []);
    expect(a).toMatchObject({ state: "unknown", hashrate: null });
  });
  it("prefers the active entry of a moved miner", () => {
    const workers = [luxor("a"), luxor("a", "INACTIVE", 0)];
    expect(mergeMiners([row("a")], workers, null)[0].state).toBe("online");
  });
  it("adds up Braiins workers and converts Gh/s", () => {
    const [a] = mergeMiners([row("a", { pool: { name: "Braiins" } })], null, [
      { state: "off", hash_rate_5m: 0, minerName: "a" },
      { state: "ok", hash_rate_5m: 1000, minerName: "a" },
    ]);
    expect(a).toMatchObject({ state: "online", hashrate: 1e12 });
  });
  it("keeps deployment status over live data", () => {
    const rows = [row("a", { status: "DEPLOYMENT_IN_PROGRESS" })];
    expect(mergeMiners(rows, [luxor("a")], null)[0].state).toBe("deploying");
  });
});

describe("summariseFleet and selectMiners", () => {
  const fleet = mergeMiners(
    [row("m10"), row("m2"), row("m1", { serialNumber: "SN9" })],
    [luxor("m10"), luxor("m2", "ACTIVE", 3e14)],
    null,
  );
  it("counts rated power for online miners only", () => {
    expect(summariseFleet(fleet)).toMatchObject({
      total: 3,
      online: 2,
      offline: 1,
      powerKw: 7,
      hashrate: 5e14,
    });
  });
  it("filters, searches and sorts", () => {
    const base = { search: "", state: "all", pool: "all" } as const;
    const names = (o: Parameters<typeof selectMiners>[1]) =>
      selectMiners(fleet, o).map((m) => m.name);
    expect(names({ ...base, sort: "name" })).toEqual(["m1", "m2", "m10"]);
    expect(names({ ...base, sort: "hashrate" })[0]).toBe("m2");
    expect(names({ ...base, sort: "status" })[0]).toBe("m1");
    expect(names({ ...base, sort: "name", search: "sn9" })).toEqual(["m1"]);
    expect(names({ ...base, sort: "name", state: "online" })).toHaveLength(2);
  });
});

describe("readPortalPrefs", () => {
  it("defaults to dark with motion on and sound off", () => {
    expect(readPortalPrefs({ get: () => undefined })).toEqual({
      darkMode: true,
      animations: true,
      snow: true,
      sound: false,
    });
  });
});
