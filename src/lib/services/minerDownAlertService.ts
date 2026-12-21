/**
 * Live up/down alerting for AUTO miners (cron_miner_down_alert, hourly).
 *
 * Deliberately separate from cron_pool_worker_status and
 * cron_hashrate_benchmark_alert: this never writes to PoolWorkerDailyMetric
 * and never reads it either. It fetches CURRENT live worker status directly
 * from Luxor/Braiins (the same on-demand pattern already used by
 * /api/workers/stats and /api/braiins-workers), compares it against each
 * miner's last-known state in MinerLiveStatus, and alerts only on a
 * transition - no debounce, the first offline check alerts.
 *
 * Every PoolSubaccount with a poolAuthId is fetched once (Luxor: one HTTP
 * call per subaccount, never batched - a batched call 403s entirely if one
 * subaccount name is unknown/unauthorized, per the guild-test-01 incident.
 * Braiins: one call per account token, whole-account, no subaccount param).
 * Live workers are grouped by owner userId so a miner with several Luxor
 * subaccounts (or one that moved between them) is matched against the
 * union, same multi-subaccount handling as hashrateBenchmarkAlertService.
 *
 * Every non-deleted, status "AUTO" miner is evaluated, benchmark configured
 * or not - unlike hashrateBenchmarkAlertService, which only evaluates
 * miners with a MinerHashrateBenchmark row.
 */

import { prisma } from "@/lib/prisma";
import {
  createLuxorClient,
  LuxorError,
  type Worker as LuxorWorker,
} from "@/lib/luxor";
import { createBraiinsClient, BraiinsError } from "@/lib/braiins";
import { pickWorkerForMiner, workerNameKey } from "@/lib/luxorWorkerDedupe";
import {
  withRetry,
  sleep,
  SUBACCOUNT_SPACING_MS,
  EXCLUDED_SUBACCOUNTS,
} from "@/lib/services/cronRetry";

type Pool = "Luxor" | "Braiins";
type BraiinsWorker = { name: string; state: string };

export interface MinerDownAlert {
  minerId: string;
  minerName: string;
  customerName: string | null;
  pool: Pool;
  downSince: Date;
}

export interface MinerRecoveredAlert {
  minerId: string;
  minerName: string;
  customerName: string | null;
  pool: Pool;
  resolvedAt: Date;
}

export interface MinerDownCheckResult {
  checkedMiners: number;
  newlyDown: MinerDownAlert[];
  recovered: MinerRecoveredAlert[];
}

/** Luxor ACTIVE -> UP, anything else -> DOWN. */
function luxorStatusToUpDown(status: string): "UP" | "DOWN" {
  return status === "ACTIVE" ? "UP" : "DOWN";
}

/** Braiins "ok"/"low" -> UP, "off"/"dis" -> DOWN. */
function braiinsStateToUpDown(state: string): "UP" | "DOWN" {
  return state === "off" || state === "dis" ? "DOWN" : "UP";
}

/** Extra attempts after withRetry, which only retries a 429. 3 total
 * attempts; covers a non-429 failure (timeout, 500, network blip) that
 * withRetry rethrows immediately, and a 429 that exhausts its own 5
 * internal retries falls through here too as a last resort. Local to this
 * service - cronRetry.ts's withRetry stays 429-only for every other cron
 * that relies on it failing fast on anything else. */
const OUTER_FETCH_RETRY_DELAYS_MS = [1000, 3000];

async function withOuterRetry<T>(
  fn: () => Promise<T>,
  label: string,
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= OUTER_FETCH_RETRY_DELAYS_MS.length) throw error;
      const delayMs = OUTER_FETCH_RETRY_DELAYS_MS[attempt];
      console.warn(
        `[Miner Down Alert] ${label}: retrying in ${delayMs}ms (attempt ${attempt + 2}/${OUTER_FETCH_RETRY_DELAYS_MS.length + 1})`,
      );
      await sleep(delayMs);
      attempt++;
    }
  }
}

export async function checkMinerDownStatus(
  now: Date = new Date(),
): Promise<MinerDownCheckResult> {
  const subaccounts = await prisma.poolSubaccount.findMany({
    where: {
      pool: { name: { in: ["Luxor", "Braiins"] } },
      poolAuthId: { not: null },
      subaccountName: { notIn: [...EXCLUDED_SUBACCOUNTS] },
    },
    select: {
      id: true,
      subaccountName: true,
      pool: { select: { name: true } },
      poolAuth: { select: { id: true, authKey: true, userId: true } },
    },
  });

  const luxorSubs = subaccounts.filter(
    (s) => s.pool.name === "Luxor" && s.poolAuth,
  );
  const braiinsSubs = subaccounts.filter(
    (s) => s.pool.name === "Braiins" && s.poolAuth,
  );

  // Live workers for the current run, grouped by owner userId so a miner
  // with several subaccounts (or that moved between them) sees the union.
  const luxorWorkersByOwner = new Map<string, LuxorWorker[]>();
  for (const [index, sub] of luxorSubs.entries()) {
    if (index > 0) await sleep(SUBACCOUNT_SPACING_MS);
    const auth = sub.poolAuth!;
    try {
      const client = createLuxorClient(auth.authKey);
      let pageNumber = 1;
      let hasMore = true;
      const workers: LuxorWorker[] = [];
      while (hasMore) {
        const label = `${sub.subaccountName} down-alert workers p${pageNumber}`;
        const page = await withOuterRetry(
          () =>
            withRetry(
              () =>
                client.getWorkers("BTC", {
                  subaccount_names: auth.authKey,
                  page_number: pageNumber,
                  page_size: 100,
                }),
              label,
            ),
          label,
        );
        workers.push(...(page.workers || []));
        hasMore = page.pagination?.next_page_url != null;
        pageNumber++;
        if (pageNumber > 20) break;
      }
      const existing = luxorWorkersByOwner.get(auth.userId) ?? [];
      luxorWorkersByOwner.set(auth.userId, existing.concat(workers));
    } catch (error) {
      const message =
        error instanceof LuxorError
          ? `${error.statusCode}: ${error.message}`
          : error instanceof Error
            ? error.message
            : "Unknown error";
      console.error(
        `[Miner Down Alert] Luxor ${sub.subaccountName} fetch failed: ${message}`,
      );
      // Leave this owner's entry absent - a partial/failed fetch must never
      // read as "down" for their miners.
    }
  }

  const braiinsWorkersByOwner = new Map<string, BraiinsWorker[]>();
  for (const [index, sub] of braiinsSubs.entries()) {
    if (index > 0) await sleep(SUBACCOUNT_SPACING_MS);
    const auth = sub.poolAuth!;
    if (!auth.userId) continue;
    try {
      const client = createBraiinsClient(auth.authKey, auth.userId);
      const braiinsLabel = `${sub.subaccountName} down-alert braiins workers`;
      const workers = await withOuterRetry(
        () => withRetry(() => client.getWorkers(), braiinsLabel),
        braiinsLabel,
      );
      const existing = braiinsWorkersByOwner.get(auth.userId) ?? [];
      braiinsWorkersByOwner.set(auth.userId, existing.concat(workers));
    } catch (error) {
      const message =
        error instanceof BraiinsError
          ? `${error.statusCode}: ${error.message}`
          : error instanceof Error
            ? error.message
            : "Unknown error";
      console.error(
        `[Miner Down Alert] Braiins ${sub.subaccountName} fetch failed: ${message}`,
      );
    }
  }

  const miners = await prisma.miner.findMany({
    where: { isDeleted: false, status: "AUTO" },
    select: {
      id: true,
      name: true,
      userId: true,
      user: { select: { name: true, companyName: true } },
      pool: { select: { name: true } },
      liveStatus: { select: { lastStatus: true } },
    },
  });

  if (miners.length === 0) {
    return { checkedMiners: 0, newlyDown: [], recovered: [] };
  }

  const newlyDown: MinerDownAlert[] = [];
  const recovered: MinerRecoveredAlert[] = [];
  const upserts: {
    minerId: string;
    pool: Pool;
    lastStatus: "UP" | "DOWN";
    downSince: Date | null;
    lastNotifiedAt?: Date;
    resolvedNotifiedAt?: Date;
  }[] = [];

  for (const miner of miners) {
    const poolName = miner.pool?.name;
    if (poolName !== "Luxor" && poolName !== "Braiins") continue;

    let liveStatus: "UP" | "DOWN" | null = null;
    if (poolName === "Luxor") {
      const workers = luxorWorkersByOwner.get(miner.userId);
      const match = workers
        ? pickWorkerForMiner(workers, miner.name)
        : undefined;
      if (match) liveStatus = luxorStatusToUpDown(match.status);
    } else {
      const workers = braiinsWorkersByOwner.get(miner.userId);
      const target = workerNameKey(miner.name);
      const match = workers?.find((w) => workerNameKey(w.name) === target);
      if (match) liveStatus = braiinsStateToUpDown(match.state);
    }

    // No live data at all for this miner this run (owner has no subaccount
    // for its pool, the fetch for that subaccount errored, or the worker
    // simply isn't in the list yet) - skip. Never report "down" from
    // missing data.
    if (liveStatus === null) continue;

    const prevStatus = miner.liveStatus?.lastStatus ?? null;
    const customerName = miner.user.name || miner.user.companyName || null;

    if (liveStatus === "DOWN" && prevStatus !== "DOWN") {
      newlyDown.push({
        minerId: miner.id,
        minerName: miner.name,
        customerName,
        pool: poolName,
        downSince: now,
      });
      upserts.push({
        minerId: miner.id,
        pool: poolName,
        lastStatus: "DOWN",
        downSince: now,
        lastNotifiedAt: now,
      });
    } else if (liveStatus === "UP" && prevStatus === "DOWN") {
      recovered.push({
        minerId: miner.id,
        minerName: miner.name,
        customerName,
        pool: poolName,
        resolvedAt: now,
      });
      upserts.push({
        minerId: miner.id,
        pool: poolName,
        lastStatus: "UP",
        downSince: null,
        resolvedNotifiedAt: now,
      });
    }
    // DOWN -> DOWN and UP -> UP: no-op, no re-alert, no write.
  }

  if (upserts.length > 0) {
    await prisma.$transaction(
      upserts.map((u) =>
        prisma.minerLiveStatus.upsert({
          where: { minerId: u.minerId },
          create: {
            minerId: u.minerId,
            pool: u.pool,
            lastStatus: u.lastStatus,
            downSince: u.downSince,
            lastNotifiedAt: u.lastNotifiedAt ?? null,
            resolvedNotifiedAt: u.resolvedNotifiedAt ?? null,
          },
          update: {
            pool: u.pool,
            lastStatus: u.lastStatus,
            downSince: u.downSince,
            ...(u.lastNotifiedAt ? { lastNotifiedAt: u.lastNotifiedAt } : {}),
            ...(u.resolvedNotifiedAt
              ? { resolvedNotifiedAt: u.resolvedNotifiedAt }
              : {}),
          },
        }),
      ),
    );
  }

  return { checkedMiners: miners.length, newlyDown, recovered };
}
