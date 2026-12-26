import { dedupeWorkers, workerNameKey } from "@/lib/luxorWorkerDedupe";

export type MinerState =
  | "online"
  | "offline"
  | "deploying"
  | "maintenance"
  /** The pool's live data couldn't be read, so we can't say. */
  | "unknown";

export interface ClientMiner {
  id: string;
  name: string;
  model: string;
  state: MinerState;
  /** H/s; null when there is no live reading. */
  hashrate: number | null;
  /** Rated power of the model in kW; null when not recorded. */
  powerKw: number | null;
  pool: string;
  location: string;
  firmware: string | null;
  serialNumber: string | null;
  macAddress: string | null;
  warrantyExpiresAt: string | null;
}

export interface MinerRow {
  id: string;
  name: string;
  status: string;
  model?: string;
  serialNumber?: string | null;
  macAddress?: string | null;
  warrantyExpiresAt?: string | null;
  hardware?: { model?: string; powerUsage?: number | string } | null;
  space?: { location?: string } | null;
  pool?: { name?: string } | null;
}

export interface LuxorWorkerRow {
  name: string;
  status: string;
  hashrate: number;
  firmware?: string;
  last_share_time?: string;
}

export interface BraiinsWorkerRow {
  state: string;
  hash_rate_5m: number;
  minerName?: string;
}

interface LiveWorker {
  active: boolean;
  hashrate: number;
  firmware: string | null;
}

function luxorByName(rows: LuxorWorkerRow[]) {
  const map = new Map<string, LiveWorker>();
  const typed = rows as Array<LuxorWorkerRow & { status: "ACTIVE" }>;
  for (const w of dedupeWorkers(typed, (row) => workerNameKey(row.name))) {
    map.set(workerNameKey(w.name), {
      active: w.status === "ACTIVE",
      hashrate: w.hashrate || 0,
      firmware: w.firmware || null,
    });
  }
  return map;
}

/** Several Braiins workers can belong to one miner: any "ok" worker means it
 * is running. Braiins reports Gh/s. */
function braiinsByMiner(rows: BraiinsWorkerRow[]) {
  const map = new Map<string, LiveWorker>();
  for (const w of rows) {
    if (!w.minerName) continue;
    const key = workerNameKey(w.minerName);
    const seen = map.get(key);
    map.set(key, {
      active: (seen?.active ?? false) || w.state === "ok",
      hashrate: (seen?.hashrate ?? 0) + (w.hash_rate_5m || 0) * 1e9,
      firmware: null,
    });
  }
  return map;
}

/** Joins the client's miners to live pool workers by name. Pass null for a
 * pool whose live data couldn't be loaded. */
export function mergeMiners(
  rows: MinerRow[],
  luxor: LuxorWorkerRow[] | null,
  braiins: BraiinsWorkerRow[] | null,
): ClientMiner[] {
  const luxorMap = luxor && luxorByName(luxor);
  const braiinsMap = braiins && braiinsByMiner(braiins);

  return rows.map((row) => {
    const pool = row.pool?.name || "Unknown";
    const live = pool === "Braiins" ? braiinsMap : luxorMap;
    const worker = live?.get(workerNameKey(row.name));

    let state: MinerState;
    if (row.status === "DEPLOYMENT_IN_PROGRESS") state = "deploying";
    else if (row.status === "UNDER_MAINTENANCE") state = "maintenance";
    else if (!live) state = "unknown";
    else state = worker?.active ? "online" : "offline";

    const readsLive = state === "online" || state === "offline";
    const power = Number(row.hardware?.powerUsage);
    return {
      id: row.id,
      name: row.name,
      model: row.hardware?.model || row.model || "Unknown model",
      state,
      hashrate: readsLive ? (worker?.hashrate ?? 0) : null,
      powerKw: power > 0 ? power : null,
      pool,
      location: row.space?.location || "Unknown",
      firmware: readsLive ? (worker?.firmware ?? null) : null,
      serialNumber: row.serialNumber || null,
      macAddress: row.macAddress || null,
      warrantyExpiresAt: row.warrantyExpiresAt ?? null,
    };
  });
}

export interface FleetSummary {
  total: number;
  online: number;
  offline: number;
  unknown: number;
  hashrate: number;
  /** Rated power of the miners that are online. */
  powerKw: number;
}

export function summariseFleet(miners: ClientMiner[]): FleetSummary {
  const summary: FleetSummary = {
    total: miners.length,
    online: 0,
    offline: 0,
    unknown: 0,
    hashrate: 0,
    powerKw: 0,
  };
  for (const m of miners) {
    summary.hashrate += m.hashrate ?? 0;
    if (m.state === "online") {
      summary.online++;
      summary.powerKw += m.powerKw ?? 0;
    } else if (m.state === "offline") summary.offline++;
    else if (m.state === "unknown") summary.unknown++;
  }
  return summary;
}

export type MinerSort = "status" | "name" | "hashrate" | "power";

const STATE_ORDER: MinerState[] = [
  "offline",
  "unknown",
  "maintenance",
  "deploying",
  "online",
];

export function selectMiners(
  miners: ClientMiner[],
  opts: {
    search: string;
    state: MinerState | "all";
    pool: string;
    sort: MinerSort;
  },
): ClientMiner[] {
  const q = opts.search.trim().toLowerCase();
  const byName = (a: ClientMiner, b: ClientMiner) =>
    a.name.localeCompare(b.name, undefined, { numeric: true });
  const compare: Record<MinerSort, (a: ClientMiner, b: ClientMiner) => number> =
    {
      name: byName,
      status: (a, b) =>
        STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state),
      hashrate: (a, b) => (b.hashrate ?? -1) - (a.hashrate ?? -1),
      power: (a, b) => (b.powerKw ?? -1) - (a.powerKw ?? -1),
    };
  return miners
    .filter(
      (m) =>
        (opts.state === "all" || m.state === opts.state) &&
        (opts.pool === "all" || m.pool === opts.pool) &&
        (!q ||
          [m.name, m.model, m.location, m.serialNumber, m.macAddress].some(
            (v) => v?.toLowerCase().includes(q),
          )),
    )
    .sort((a, b) => compare[opts.sort](a, b) || byName(a, b));
}
