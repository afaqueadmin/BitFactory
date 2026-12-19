"use client";

import { useEffect, useState } from "react";
import type { PurchasePriceSummary } from "@/lib/helpers/paybackPurchasePrice";

/**
 * The "bought at" BTC price for a payback page's BTC view.
 * endpoint: /api/payback-purchase-price (client page) or
 * /api/payback-purchase-price-company (company page). Null while loading or
 * on failure; the page then falls back to today's price.
 */
export function usePaybackPurchasePrice(endpoint: string) {
  const [summary, setSummary] = useState<PurchasePriceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const response = await fetch(endpoint);
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.error || "Failed to load the purchase price");
        }
        if (!cancelled) setSummary(data.data as PurchasePriceSummary);
      } catch (err) {
        console.warn("[Payback] Purchase price fetch failed:", err);
        if (!cancelled) {
          setSummary(null);
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load the purchase price",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  return { summary, loading, error };
}
