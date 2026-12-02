"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { Save as SaveIcon } from "@mui/icons-material";
import { MinerModel, MINER_LABELS } from "@/lib/helpers/paybackCalculations";
import {
  PAYBACK_RATE_MODELS,
  PaybackRateSpace,
  spaceLabel,
} from "@/lib/helpers/paybackLocationRates";
import { useDaylight } from "@/lib/daylight";
import { useDaylightAdminSx } from "@/components/daylight/AdminPage";

interface RateRow {
  spaceId: string;
  minerModel: string;
  monthlyAmount: number;
}

interface ClientOption {
  id: string;
  name: string | null;
  email: string;
}

type Cells = Record<string, string>; // `${spaceId}:${model}` -> typed value

const cellKey = (spaceId: string, model: MinerModel) => `${spaceId}:${model}`;

const toCells = (rows: RateRow[]): Cells =>
  Object.fromEntries(
    rows.map((r) => [`${r.spaceId}:${r.minerModel}`, String(r.monthlyAmount)]),
  );

/**
 * CLIENT payback monthly bill per location (Space) and miner model: the
 * defaults for every client, or one client's own rates. A blank cell
 * inherits (client -> default -> the global Monthly Invoicing Amount).
 */
export default function PaybackLocationRatesCard({
  globalAmounts,
}: {
  globalAmounts: Record<MinerModel, string>;
}) {
  const { d } = useDaylight();
  const ds = useDaylightAdminSx();
  const [client, setClient] = useState<ClientOption | null>(null);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [spaces, setSpaces] = useState<PaybackRateSpace[]>([]);
  const [defaults, setDefaults] = useState<Cells>({});
  const [saved, setSaved] = useState<Cells>({});
  const [cells, setCells] = useState<Cells>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const apply = useCallback(
    (data: {
      spaces: PaybackRateSpace[];
      defaults: RateRow[];
      overrides: RateRow[];
      clients?: ClientOption[];
    }) => {
      setSpaces(data.spaces);
      if (data.clients) setClients(data.clients);
      setDefaults(toCells(data.defaults));
      const own = toCells(client ? data.overrides : data.defaults);
      setSaved(own);
      setCells(own);
    },
    [client],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const params = client ? `?userId=${encodeURIComponent(client.id)}` : "";
    fetch(`/api/admin/payback-location-rates${params}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok || !body.success) {
          throw new Error(body.error || "Failed to load location rates");
        }
        if (!cancelled) apply(body.data);
      })
      .catch((err) => {
        if (!cancelled)
          setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, apply]);

  const changed = spaces.flatMap((s) =>
    PAYBACK_RATE_MODELS.filter(
      (m) =>
        (cells[cellKey(s.id, m)] ?? "").trim() !==
        (saved[cellKey(s.id, m)] ?? ""),
    ).map((m) => {
      const value = (cells[cellKey(s.id, m)] ?? "").trim();
      return {
        spaceId: s.id,
        minerModel: m,
        monthlyAmount: value === "" ? null : Number(value),
      };
    }),
  );

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/admin/payback-location-rates", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: client?.id ?? null, rates: changed }),
      });
      const body = await res.json();
      if (!res.ok || !body.success) {
        throw new Error(body.error || "Failed to save location rates");
      }
      apply(body.data);
      setSuccess("Location rates saved");
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // What a blank cell falls back to.
  const inherited = (spaceId: string, model: MinerModel) =>
    (client ? defaults[cellKey(spaceId, model)] : undefined) ??
    globalAmounts[model];

  return (
    <Paper elevation={0} sx={{ ...ds.cardSx, ...ds.inputSx, mt: 3 }}>
      <Typography component="h2" sx={{ ...ds.sectionTitleSx, mb: "4px" }}>
        Location Rates
      </Typography>
      <Typography sx={{ mb: 2, fontSize: 13, color: d.muted }}>
        Monthly invoicing amount per miner at each location. Pick a client to
        give them their own rates. A blank cell uses the
        {client ? " location's default rate, then the" : ""} Monthly Invoicing
        Amount above.
      </Typography>

      <Autocomplete
        options={clients}
        value={client}
        onChange={(_e, value) => setClient(value)}
        getOptionLabel={(c) => `${c.name || c.email} (${c.email})`}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        renderInput={(params) => (
          <TextField
            {...params}
            size="small"
            label="Client"
            placeholder="All clients (default rates)"
            InputLabelProps={{ shrink: true }}
          />
        )}
        sx={{ maxWidth: 420, mb: 2 }}
      />

      {error && (
        <Alert severity="error" sx={{ mb: 2, ...ds.alertSx("error") }}>
          {error}
        </Alert>
      )}
      {success && (
        <Alert severity="success" sx={{ mb: 2, ...ds.alertSx("success") }}>
          {success}
        </Alert>
      )}

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
          <CircularProgress size={28} />
        </Box>
      ) : spaces.length === 0 ? (
        <Typography sx={{ fontSize: 13, color: d.muted }}>
          No locations yet. Add a Space first.
        </Typography>
      ) : (
        <Box sx={{ overflowX: "auto" }}>
          <Table size="small" sx={ds.tableSx}>
            <TableHead>
              <TableRow>
                <TableCell>Location</TableCell>
                {PAYBACK_RATE_MODELS.map((m) => (
                  <TableCell key={m}>{MINER_LABELS[m]} ($ / month)</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {spaces.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>{spaceLabel(s)}</TableCell>
                  {PAYBACK_RATE_MODELS.map((m) => (
                    <TableCell key={m}>
                      <TextField
                        size="small"
                        type="number"
                        value={cells[cellKey(s.id, m)] ?? ""}
                        placeholder={inherited(s.id, m) || ""}
                        onChange={(e) =>
                          setCells({
                            ...cells,
                            [cellKey(s.id, m)]: e.target.value,
                          })
                        }
                        inputProps={{
                          step: "0.01",
                          min: "0",
                          "aria-label": `${spaceLabel(s)} ${MINER_LABELS[m]}`,
                        }}
                        sx={{ width: 140 }}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}

      <Box sx={{ mt: 3, display: "flex", justifyContent: "flex-end" }}>
        <Button
          variant="contained"
          startIcon={
            saving ? (
              <CircularProgress size={20} sx={{ color: "inherit" }} />
            ) : (
              <SaveIcon />
            )
          }
          onClick={handleSave}
          disabled={saving || loading || changed.length === 0}
          sx={ds.primaryBtnSx}
        >
          {saving
            ? "Saving..."
            : client
              ? `Save ${client.name || client.email}'s rates`
              : "Save default rates"}
        </Button>
      </Box>
    </Paper>
  );
}
