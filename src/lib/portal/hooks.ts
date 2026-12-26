"use client";

import { useQuery } from "@tanstack/react-query";
import type { Invoice } from "@prisma/client";
import {
  BraiinsWorkerRow,
  LuxorWorkerRow,
  MinerRow,
  mergeMiners,
} from "./miners";

const LIVE_REFRESH = 5 * 60 * 1000;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "include" });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.success === false) {
    throw new Error(body?.error || "Request failed");
  }
  return body;
}

export function useBalance() {
  return useQuery({
    queryKey: ["portal", "balance"],
    queryFn: async () =>
      Number((await getJson<{ balance: number }>("/api/user/balance")).balance),
    staleTime: 60 * 1000,
  });
}

interface DailyCosts {
  totalDailyCost: number;
  miners: { status: string; powerUsage: number }[];
}

export function useDailyCosts() {
  return useQuery({
    queryKey: ["portal", "daily-costs"],
    queryFn: () => getJson<DailyCosts>("/api/miners/daily-costs"),
    staleTime: 60 * 1000,
  });
}

interface WorkersStats {
  activeWorkers: number;
  inactiveWorkers: number;
  activePoolNames: string[];
}

export function useWorkersStats(subaccounts: string) {
  return useQuery({
    queryKey: ["portal", "workers-stats", subaccounts],
    queryFn: async () =>
      (
        await getJson<{ data: WorkersStats }>(
          `/api/workers/stats?subaccounts=${subaccounts}`,
        )
      ).data,
    staleTime: 60 * 1000,
    refetchInterval: LIVE_REFRESH,
  });
}

interface PoolSummary {
  miners: number;
  hashrate: number;
  activeWorkers: number;
  hashprice: number;
  efficiency_5m: number;
  uptime_24h: number;
}

export interface MinersSummary {
  totalHashrate: number;
  hashprice: number;
  efficiency_5m: number;
  uptime_24h: number;
  activePoolNames: string[];
  pools: { luxor: PoolSummary; braiins: PoolSummary };
}

export function useMinersSummary(subaccounts: string) {
  return useQuery({
    queryKey: ["portal", "miners-summary", subaccounts],
    queryFn: async () =>
      (
        await getJson<{ data: MinersSummary }>(
          `/api/miners/summary?subaccounts=${subaccounts}`,
        )
      ).data,
    staleTime: 60 * 1000,
    refetchInterval: LIVE_REFRESH,
  });
}

export function useEarnings(subaccounts: string) {
  return useQuery({
    queryKey: ["portal", "earnings", subaccounts],
    queryFn: async () => {
      const r = await getJson<{
        totalEarnings?: { btc?: number };
        pendingPayouts?: { btc?: number };
      }>(`/api/wallet/earnings-summary?subaccounts=${subaccounts}`);
      return {
        lifetime: r.totalEarnings?.btc ?? 0,
        pending: r.pendingPayouts?.btc ?? 0,
      };
    },
    staleTime: 60 * 1000,
  });
}

/** BTC earned over the last 30 full days, up to yesterday. Always covers every
 * subaccount: the route has no filter. */
export function useMined30d() {
  return useQuery({
    queryKey: ["portal", "mined-30d"],
    queryFn: async () =>
      (
        await getJson<{ data: { earnings: number }[] }>(
          // The route returns `days` + 1 days.
          "/api/mining/daily-performance?days=29",
        )
      ).data.reduce((sum, day) => sum + Number(day.earnings || 0), 0),
    staleTime: 60 * 1000,
  });
}

export function useRecentInvoices(userId?: string) {
  return useQuery({
    queryKey: ["portal", "recent-invoices", userId],
    queryFn: async () =>
      (
        await getJson<{ invoices: Invoice[] }>(
          `/api/accounting/invoices?customerId=${userId}&limit=5`,
        )
      ).invoices,
    enabled: !!userId,
    staleTime: 60 * 1000,
  });
}

/** The client's miners joined to live pool status. */
export function useClientMiners(subaccounts: string) {
  return useQuery({
    queryKey: ["portal", "miners", subaccounts],
    queryFn: async () => {
      const { miners } = await getJson<{ miners: MinerRow[] }>(
        "/api/miners/user",
      );
      const isBraiins = (m: MinerRow) => m.pool?.name === "Braiins";
      const workers = <T>(needed: boolean, url: string) =>
        needed
          ? getJson<{ data?: { workers?: T[] } }>(url)
              .then((r) => r.data?.workers ?? null)
              .catch(() => null)
          : Promise.resolve([] as T[]);

      const [luxor, braiins] = await Promise.all([
        workers<LuxorWorkerRow>(
          miners.some((m) => !isBraiins(m)),
          `/api/luxor?endpoint=workers&currency=BTC&page_size=1000&subaccounts=${subaccounts}`,
        ),
        workers<BraiinsWorkerRow>(
          miners.some(isBraiins),
          "/api/braiins?endpoint=workers",
        ),
      ]);
      return mergeMiners(miners, luxor, braiins);
    },
    staleTime: LIVE_REFRESH,
    refetchInterval: LIVE_REFRESH,
  });
}
