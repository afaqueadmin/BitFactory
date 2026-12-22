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
  PaybackRateField,
  PaybackRateProfile,
  PaybackRateSpace,
  spaceLabel,
} from "@/lib/helpers/paybackLocationRates";
import { useDaylight } from "@/lib/daylight";
import { useDaylightAdminSx } from "@/components/daylight/AdminPage";

interface RateRow {
  spaceId: string;
  minerModel: string;
  monthlyAmount: number | null;
  machineCost: number | null;
  hostingRate: number | null;
}

interface ClientOption {
  id: string;
  name: string | null;
  email: string;
}

// Bill and Hosting Charges stay next to each other (they are saved and
// cleared together); Machine Cost, independent, comes last.
const FIELDS: PaybackRateField[] = [
  "monthlyAmount",
  "hostingRate",
  "machineCost",
];
const FIELD_STEP: Record<PaybackRateField, string> = {
  monthlyAmount: "0.01",
  machineCost: "0.01",
  hostingRate: "0.00001",
};

type Cells = Record<string, string>; // `${spaceId}:${model}:${field}` -> typed value

const cellKey = (spaceId: string, model: MinerModel, field: PaybackRateField) =>
  `${spaceId}:${model}:${field}`;

const toCells = (rows: RateRow[]): Cells =>
  Object.fromEntries(
    rows.flatMap((r) =>
      FIELDS.filter((f) => r[f] !== null).map((f) => [
        cellKey(r.spaceId, r.minerModel as MinerModel, f),
        String(r[f]),
      ]),
    ),
  );

/**
 * Payback values per location (Space) and miner model: monthly bill and
 * machine cost. CLIENT edits the defaults for every client or one client's
 * own values; COMPANY (self-mining) has one shared set. A blank cell
 * inherits: client -> location default -> the standard value above (CLIENT
 * machine cost: the client's invoiced amount minus the bill).
 */
export default function PaybackLocationRatesCard({
  profile,
  standard,
}: {
  profile: PaybackRateProfile;
  /** The standard values above the card, shown as what a blank cell uses. */
  standard: Record<PaybackRateField, Partial<Record<MinerModel, string>>>;
}) {
  const { d } = useDaylight();
  const ds = useDaylightAdminSx();
  const isClient = profile === "CLIENT";
  const billName = isClient ? "Monthly" : "Operating cost";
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
    const params = new URLSearchParams({ profile });
    if (client) params.set("userId", client.id);
    fetch(`/api/admin/payback-location-rates?${params}`)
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
  }, [profile, client, apply]);

  // One entry per space+model with only the fields that changed.
  const changed = spaces.flatMap((s) =>
    PAYBACK_RATE_MODELS.flatMap((m) => {
      const entry: Record<string, unknown> = { spaceId: s.id, minerModel: m };
      let any = false;
      for (const f of FIELDS) {
        const value = (cells[cellKey(s.id, m, f)] ?? "").trim();
        if (value === (saved[cellKey(s.id, m, f)] ?? "")) continue;
        entry[f] = value === "" ? null : Number(value);
        any = true;
      }
      return any ? [entry] : [];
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
        body: JSON.stringify({
          profile,
          userId: client?.id ?? null,
          rates: changed,
        }),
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
  const inherited = (
    spaceId: string,
    model: MinerModel,
    field: PaybackRateField,
  ) =>
    (client ? defaults[cellKey(spaceId, model, field)] : undefined) ??
    standard[field][model] ??
    (isClient && field === "machineCost" ? "Invoiced − bill" : "");

  return (
    <Paper elevation={0} sx={{ ...ds.cardSx, ...ds.inputSx, mt: 3 }}>
      <Typography component="h2" sx={{ ...ds.sectionTitleSx, mb: "4px" }}>
        Location Rates
      </Typography>
      <Typography sx={{ mb: 2, fontSize: 13, color: d.muted }}>
        {isClient
          ? "Monthly invoicing amount, hosting charges and machine cost per miner at each location. Pick a client to give them their own values. A blank cell uses the "
          : "Monthly operating cost, hosting charges and machine cost per miner at each location, for self-mining accounts. A blank cell uses the "}
        {client ? "location's default, then the " : ""}
        {isClient
          ? "Standard Monthly Amount above; a blank machine cost uses the client's invoiced amount minus the monthly bill."
          : "Standard values above."}
        {
          " Hosting Charges and the bill are saved and cleared together; Machine Cost stands on its own."
        }
      </Typography>

      {isClient && (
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
      )}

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
                {PAYBACK_RATE_MODELS.flatMap((m) => [
                  <TableCell key={`${m}:bill`}>
                    {MINER_LABELS[m]} {billName} ($ / month)
                  </TableCell>,
                  <TableCell key={`${m}:hosting`}>
                    {MINER_LABELS[m]} Hosting Charges ($/kWh)
                  </TableCell>,
                  <TableCell key={`${m}:cost`}>
                    {MINER_LABELS[m]} Machine cost ($)
                  </TableCell>,
                ])}
              </TableRow>
            </TableHead>
            <TableBody>
              {spaces.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>{spaceLabel(s)}</TableCell>
                  {PAYBACK_RATE_MODELS.flatMap((m) =>
                    FIELDS.map((f) => (
                      <TableCell key={`${m}:${f}`}>
                        <TextField
                          size="small"
                          type="number"
                          value={cells[cellKey(s.id, m, f)] ?? ""}
                          placeholder={inherited(s.id, m, f)}
                          onChange={(e) =>
                            setCells({
                              ...cells,
                              [cellKey(s.id, m, f)]: e.target.value,
                            })
                          }
                          inputProps={{
                            step: FIELD_STEP[f],
                            min: "0",
                            "aria-label": `${spaceLabel(s)} ${MINER_LABELS[m]} ${
                              f === "machineCost"
                                ? "machine cost"
                                : f === "hostingRate"
                                  ? "hosting charges"
                                  : billName
                            }`,
                          }}
                          sx={{ width: 140 }}
                        />
                      </TableCell>
                    )),
                  )}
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
              : isClient
                ? "Save default rates"
                : "Save location rates"}
        </Button>
      </Box>
    </Paper>
  );
}
