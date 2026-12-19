"use client";

/**
 * Year-by-year BTC for one machine (BTC view of the payback pages), so the
 * April 2028 halving's effect on mining is visible year by year.
 *
 * Bills depend on the BTC price, so the card has its own price picker over
 * the scenario table's columns. Per strategy:
 * - 0 / 1A / 1B: BTC is sold monthly for the bill, so net = mined − bills.
 * - 2: bills are paid from outside USD but counted at their BTC value, so
 *   net = mined − bills, matching the table's Net Profit.
 * - 3: nothing is sold during the life; the loan (bills + interest) is
 *   repaid at the end by selling BTC at the picked price.
 * Cumulative starts at minus the BTC paid for the machine, so the row where
 * it turns positive is when the machine has paid for itself in BTC.
 */

import { useMemo, useState } from "react";
import {
  Box,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { RADIUS_CARD, useDaylight } from "@/lib/daylight";
import { PaybackStrategyKey } from "@/lib/helpers/paybackStrategyCopy";
import {
  calculateYearlyBtcBreakdown,
  usdToBtc,
} from "@/lib/helpers/paybackBtcCalculations";
import { formatBtc } from "@/lib/helpers/paybackBtcRows";

export interface BtcPriceOption {
  label: string;
  price: number;
}

interface Props {
  strategy: PaybackStrategyKey;
  /** Daily BTC for the selected miner / OS. */
  dailyBtc: number;
  monthlyBillUsd: number;
  machineCostBtc: number;
  /** Strategy 3: bills + interest owed at end of life, in USD. */
  loanBalanceUsd: number;
  priceOptions: BtcPriceOption[];
}

const formatUsd = (value: number) =>
  `$${Math.round(value).toLocaleString("en-US")}`;

const formatPeriod = (start: Date, end: Date) => {
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
  return `${fmt(start)} – ${fmt(end)}`;
};

export default function PaybackBtcYearlyCard({
  strategy,
  dailyBtc,
  monthlyBillUsd,
  machineCostBtc,
  loanBalanceUsd,
  priceOptions,
}: Props) {
  const { d, fonts } = useDaylight();
  const [priceIndex, setPriceIndex] = useState(0);
  const option = priceOptions[Math.min(priceIndex, priceOptions.length - 1)];
  const price = option?.price ?? 0;

  // Every strategy but 3 counts the year's bills against that year's BTC
  // (Strategy 2 at their BTC value, as its table's net profit does).
  const sellsMonthly = strategy !== "STRATEGY_3";
  const loanRepaymentBtc =
    strategy === "STRATEGY_3" ? usdToBtc(loanBalanceUsd, price) : 0;

  const rows = useMemo(() => {
    const years = calculateYearlyBtcBreakdown(dailyBtc, price, monthlyBillUsd);
    let cumulative = -machineCostBtc;
    return years.map((year) => {
      const net = sellsMonthly ? year.netBtc : year.minedBtc;
      cumulative += net;
      return { ...year, net, cumulative };
    });
  }, [dailyBtc, price, monthlyBillUsd, machineCostBtc, sellsMonthly]);

  const finalBalance =
    (rows[rows.length - 1]?.cumulative ?? -machineCostBtc) - loanRepaymentBtc;

  const billsHeader =
    strategy === "STRATEGY_3"
      ? "Bills Borrowed (BTC)"
      : strategy === "STRATEGY_2"
        ? "Bills (BTC value)"
        : "Bills Paid (BTC)";

  const headSx = {
    fontFamily: fonts.body,
    fontWeight: 600,
    fontSize: 10,
    textTransform: "uppercase",
    letterSpacing: ".015em",
    color: d.muted,
    borderBottomColor: d.border,
    whiteSpace: "nowrap",
  } as const;
  const cellSx = {
    fontFamily: fonts.body,
    fontSize: "0.8rem",
    color: d.text,
    borderBottomColor: d.border,
    whiteSpace: "nowrap",
  } as const;
  const signed = (value: number) => ({
    ...cellSx,
    color: value < 0 ? d.danger : d.text,
  });

  return (
    <Box
      sx={{
        mt: { xs: "18px", md: "22px" },
        bgcolor: d.surface,
        border: `1px solid ${d.border}`,
        borderRadius: RADIUS_CARD,
        boxShadow: d.shadow,
        overflow: "hidden",
      }}
    >
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          px: { xs: "14px", sm: "18px" },
          py: "12px",
          borderBottom: `1px solid ${d.border}`,
        }}
      >
        <Box>
          <Typography
            sx={{ fontFamily: fonts.heading, fontWeight: 700, fontSize: 16 }}
          >
            Year-by-Year BTC
          </Typography>
          <Typography sx={{ fontSize: 12, color: d.muted }}>
            Per machine. Mining halves after the April 2028 halving.
          </Typography>
        </Box>
        <TextField
          select
          size="small"
          label="BTC price for bills"
          value={Math.min(priceIndex, priceOptions.length - 1)}
          onChange={(e) => setPriceIndex(Number(e.target.value))}
          InputLabelProps={{ shrink: true }}
          sx={{ width: 220 }}
        >
          {priceOptions.map((opt, index) => (
            <MenuItem key={`${opt.label}-${index}`} value={index}>
              {opt.label} — {formatUsd(opt.price)}
            </MenuItem>
          ))}
        </TextField>
      </Box>

      <Box sx={{ overflowX: "auto" }}>
        <Table size="small" sx={{ minWidth: 720 }}>
          <TableHead sx={{ backgroundColor: d.tableHead }}>
            <TableRow>
              <TableCell sx={headSx}>Year</TableCell>
              <TableCell sx={headSx}>Period</TableCell>
              <TableCell sx={headSx} align="right">
                BTC Mined
              </TableCell>
              <TableCell sx={headSx} align="right">
                {billsHeader}
              </TableCell>
              <TableCell sx={headSx} align="right">
                Net BTC
              </TableCell>
              <TableCell sx={headSx} align="right">
                Cumulative (after machine)
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            <TableRow>
              <TableCell sx={cellSx}>Start</TableCell>
              <TableCell sx={{ ...cellSx, color: d.muted }}>
                Machine purchase
              </TableCell>
              <TableCell sx={cellSx} align="right">
                —
              </TableCell>
              <TableCell sx={cellSx} align="right">
                —
              </TableCell>
              <TableCell sx={signed(-machineCostBtc)} align="right">
                {formatBtc(-machineCostBtc)}
              </TableCell>
              <TableCell sx={signed(-machineCostBtc)} align="right">
                {formatBtc(-machineCostBtc)}
              </TableCell>
            </TableRow>
            {rows.map((row) => (
              <TableRow key={row.year}>
                <TableCell sx={cellSx}>Year {row.year}</TableCell>
                <TableCell sx={{ ...cellSx, color: d.muted }}>
                  {formatPeriod(row.startDate, row.endDate)}
                </TableCell>
                <TableCell sx={cellSx} align="right">
                  {formatBtc(row.minedBtc)}
                </TableCell>
                <TableCell
                  sx={{ ...cellSx, color: sellsMonthly ? d.text : d.muted }}
                  align="right"
                >
                  {formatBtc(row.chargesBtc)}
                </TableCell>
                <TableCell sx={signed(row.net)} align="right">
                  {formatBtc(row.net)}
                </TableCell>
                <TableCell sx={signed(row.cumulative)} align="right">
                  {formatBtc(row.cumulative)}
                </TableCell>
              </TableRow>
            ))}
            {strategy === "STRATEGY_3" && (
              <TableRow>
                <TableCell sx={cellSx}>End</TableCell>
                <TableCell sx={{ ...cellSx, color: d.muted }}>
                  Loan repaid ({formatUsd(loanBalanceUsd)})
                </TableCell>
                <TableCell sx={cellSx} align="right">
                  —
                </TableCell>
                <TableCell sx={cellSx} align="right">
                  —
                </TableCell>
                <TableCell sx={signed(-loanRepaymentBtc)} align="right">
                  {formatBtc(-loanRepaymentBtc)}
                </TableCell>
                <TableCell sx={signed(finalBalance)} align="right">
                  {formatBtc(finalBalance)}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Box>

      {(strategy === "STRATEGY_2" || strategy === "STRATEGY_3") && (
        <Typography
          sx={{
            px: { xs: "14px", sm: "18px" },
            py: "10px",
            fontSize: 12,
            color: d.muted,
            borderTop: `1px solid ${d.border}`,
            bgcolor: d.tableHead,
          }}
        >
          {strategy === "STRATEGY_2"
            ? "Strategy 2 pays the bills from outside USD; they are counted here at their BTC value at the selected price, the same as the table's Net Profit."
            : "Strategy 3 sells no BTC during the machine's life; the loan (bills + interest) is repaid at the end by selling BTC at the selected price."}
        </Typography>
      )}
    </Box>
  );
}
