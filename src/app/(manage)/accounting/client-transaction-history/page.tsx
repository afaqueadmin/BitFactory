"use client";

import React, { useState, useEffect } from "react";
import {
  Box,
  Button,
  Typography,
  Stack,
  Alert,
  CircularProgress,
  LinearProgress,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Pagination,
  OutlinedInput,
  Checkbox,
  ListItemText,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import {
  Refresh as RefreshIcon,
  Receipt as ReceiptIcon,
} from "@mui/icons-material";
import AdminValueCard from "@/components/admin/AdminValueCard";
import { dedupeInFlight } from "@/lib/dedupeInFlight";
import { useDaylight } from "@/lib/daylight";
import {
  CellNote,
  DaylightAdminPage,
  DaylightPageHeader,
  DaylightStatusPill,
  useDaylightAdminSx,
} from "@/components/daylight/AdminPage";

// Types
interface Customer {
  id: string;
  email: string;
  name: string | null;
  companyName: string | null;
}

interface ClientTransaction {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  pool: "Luxor" | "Braiins";
  date_time: string;
  transaction_type: "credit" | "debit";
  currency_amount: number;
  usd_equivalent: number;
  transaction_category: string;
  transaction_id: string;
  subaccount_name: string;
}

interface TransactionStats {
  totalCredits: number;
  totalDebits: number;
  netAmount: number;
  totalCreditsUsd: number;
  totalDebitsUsd: number;
  netAmountUsd: number;
}

interface ApiResponse {
  success: boolean;
  data: {
    transactions: ClientTransaction[];
    summary: TransactionStats;
    poolBreakdown: {
      luxor: TransactionStats;
      braiins: TransactionStats;
    };
    customers: Customer[];
    pagination: {
      page: number;
      pageSize: number;
      total: number;
      totalPages: number;
    };
    /** Pool fetches that failed (the rest of the data still loaded). */
    warnings?: string[];
  };
  timestamp: string;
  error?: string;
}

type SortField =
  "customerName" | "dateTime" | "pool" | "type" | "amount" | "amountUsd";

/** Everything the server is asked for; a change loads it again. */
interface Query {
  /** null means every customer. */
  customerIds: string[] | null;
  poolFilter: "all" | "luxor" | "braiins";
  typeFilter: "all" | "credit" | "debit";
  startDate: string;
  endDate: string;
  page: number;
  sortField: SortField;
  sortOrder: "asc" | "desc";
  /** Read the pools again, not the server's cached result. */
  refresh: boolean;
}

interface Results {
  customers: Customer[];
  transactions: ClientTransaction[];
  pagination: ApiResponse["data"]["pagination"];
  warnings: string[];
}

const PAGE_SIZE = 20;

// Utility: Format date for API
const formatDateForApi = (date: Date): string => {
  return date.toISOString().split("T")[0];
};

const historyUrl = (query: Query) => {
  const params = new URLSearchParams({
    pool: query.poolFilter,
    type: query.typeFilter,
    start_date: query.startDate,
    end_date: query.endDate,
    sort: query.sortField,
    order: query.sortOrder,
    page: String(query.page),
    page_size: String(PAGE_SIZE),
  });
  if (query.customerIds?.length) {
    params.set("customerIds", query.customerIds.join(","));
  }
  if (query.refresh) params.set("refresh", "1");
  return `/api/admin/client-transaction-history?${params}`;
};

export default function ClientTransactionHistoryPage() {
  const { d, fonts } = useDaylight();
  const ds = useDaylightAdminSx();
  const [query, setQuery] = useState<Query>({
    customerIds: null,
    poolFilter: "all",
    typeFilter: "all",
    startDate: formatDateForApi(new Date("2020-01-01")),
    endDate: formatDateForApi(new Date()),
    page: 1,
    sortField: "dateTime",
    sortOrder: "desc",
    refresh: false,
  });
  const [results, setResults] = useState<Results>({
    customers: [],
    transactions: [],
    pagination: { page: 1, pageSize: PAGE_SIZE, total: 0, totalPages: 1 },
    warnings: [],
  });
  const [stats, setStats] = useState<TransactionStats>({
    totalCredits: 0,
    totalDebits: 0,
    netAmount: 0,
    totalCreditsUsd: 0,
    totalDebitsUsd: 0,
    netAmountUsd: 0,
  });
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // A slower, older answer must not replace a newer one
    let stale = false;
    const url = historyUrl(query);
    setFetching(true);
    setError(null);

    // Shared while in flight: React Strict Mode runs this effect twice in
    // development.
    dedupeInFlight(url, async (): Promise<ApiResponse> => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`API returned status ${response.status}`);
      }
      return response.json();
    })
      .then((body) => {
        if (stale) return;
        if (!body.success) {
          throw new Error(body.error || "Failed to fetch transactions");
        }
        setStats(body.data.summary);
        setResults({
          customers: body.data.customers,
          transactions: body.data.transactions,
          pagination: body.data.pagination,
          warnings: body.data.warnings ?? [],
        });
      })
      .catch((err) => {
        if (stale) return;
        console.error("[Client Transaction History] Error fetching:", err);
        setError(err instanceof Error ? err.message : "Unknown error occurred");
        setResults((prev) => ({
          ...prev,
          transactions: [],
          pagination: { ...prev.pagination, total: 0, totalPages: 1 },
          warnings: [],
        }));
      })
      .finally(() => {
        if (stale) return;
        setLoading(false);
        setFetching(false);
      });

    return () => {
      stale = true;
    };
  }, [query]);

  // Any change other than the page itself goes back to the first page
  const updateQuery = (changes: Partial<Query>) =>
    setQuery((prev) => ({ ...prev, page: 1, refresh: false, ...changes }));

  // The picker's ticks: every customer until one is changed
  const selectedCustomerIds =
    query.customerIds ?? results.customers.map((c) => c.id);

  const handleCustomerChange = (customerIds: string | string[]) => {
    const validIds = (
      Array.isArray(customerIds) ? customerIds : [customerIds]
    ).filter((id) => id && id.trim());
    // All of them is sent as none, the same request as the first load
    updateQuery({
      customerIds:
        validIds.length === results.customers.length ? null : validIds,
    });
  };

  const handlePoolChange = (
    _event: React.MouseEvent<HTMLElement>,
    newPool: string | null,
  ) => {
    if (newPool === null) return; // Prevent deselecting all
    updateQuery({ poolFilter: newPool as Query["poolFilter"] });
  };

  const handleTypeChange = (event: { target: { value: string } }) => {
    updateQuery({ typeFilter: event.target.value as Query["typeFilter"] });
  };

  const handleStartDateChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    updateQuery({ startDate: event.target.value });
  };

  const handleEndDateChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    updateQuery({ endDate: event.target.value });
  };

  const handleRefresh = () => {
    setQuery((prev) => ({ ...prev, refresh: true }));
  };

  const handleSort = (field: SortField) => {
    updateQuery({
      sortField: field,
      sortOrder:
        query.sortField === field && query.sortOrder === "asc" ? "desc" : "asc",
    });
  };

  const handlePageChange = (page: number) => updateQuery({ page });

  const { sortField, sortOrder } = query;
  const { page, pageSize, total, totalPages } = results.pagination;
  const isRefreshing = fetching && query.refresh;

  if (loading) {
    return (
      <Box
        sx={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          minHeight: "100vh",
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  return (
    <DaylightAdminPage>
      <DaylightPageHeader
        title="Client Transaction History"
        description="Pool payouts (credits) and charges (debits) for the selected customers."
        actions={
          <Button
            variant="outlined"
            startIcon={<RefreshIcon />}
            onClick={handleRefresh}
            disabled={fetching || selectedCustomerIds.length === 0}
            sx={ds.outlineBtnSx}
          >
            {isRefreshing ? "Refreshing..." : "Refresh"}
          </Button>
        }
      />

      {/* Stats Cards */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit, minmax(min(200px, 100%), 1fr))",
          gap: { xs: "12px", sm: "16px", md: "20px" },
          mb: { xs: "20px", md: "24px" },
        }}
      >
        <AdminValueCard
          daylight
          title="Total Credits"
          value={stats.totalCredits.toFixed(8)}
          subtitle="BTC"
        />
        <AdminValueCard
          daylight
          title="Total Debits"
          value={stats.totalDebits.toFixed(8)}
          subtitle="BTC"
        />
      </Box>

      {/* Filter Panel */}
      <Paper
        elevation={0}
        sx={{ ...ds.cardSx, ...ds.inputSx, mb: { xs: "20px", md: "24px" } }}
      >
        <Typography
          component="h2"
          sx={{ ...ds.sectionTitleSx, fontSize: 14, mb: "12px" }}
        >
          Filters
        </Typography>

        <Stack spacing={2}>
          {/* Customer Multi-Select */}
          <FormControl fullWidth>
            <InputLabel>Select Customers</InputLabel>
            <Select
              multiple
              value={selectedCustomerIds}
              onChange={(e) =>
                handleCustomerChange(
                  typeof e.target.value === "string"
                    ? e.target.value.split(",")
                    : e.target.value,
                )
              }
              input={<OutlinedInput label="Select Customers" />}
              renderValue={(selected) =>
                `${(selected as string[]).length} customer(s) selected`
              }
            >
              {/* Select All Option */}
              <MenuItem disableRipple>
                <Checkbox
                  checked={
                    results.customers.length > 0 &&
                    selectedCustomerIds.length === results.customers.length
                  }
                  indeterminate={
                    selectedCustomerIds.length > 0 &&
                    selectedCustomerIds.length < results.customers.length
                  }
                  onChange={() => {
                    if (selectedCustomerIds.length > 0) {
                      handleCustomerChange([]);
                    } else {
                      const allIds = results.customers.map((c) => c.id);
                      handleCustomerChange(allIds);
                    }
                  }}
                />
                <ListItemText primary="Select All" />
              </MenuItem>

              {/* Individual Customers */}
              {results.customers.map((customer) => (
                <MenuItem key={customer.id} value={customer.id}>
                  <Checkbox
                    checked={selectedCustomerIds.includes(customer.id)}
                  />
                  <ListItemText
                    primary={customer.name || customer.email}
                    secondary={customer.companyName || customer.email}
                  />
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          {/* Pool Filter Toggle */}
          <Box>
            <Typography
              sx={{
                mb: "6px",
                fontSize: 12.5,
                fontWeight: 600,
                color: d.muted,
              }}
            >
              Pool
            </Typography>
            <ToggleButtonGroup
              value={query.poolFilter}
              exclusive
              onChange={handlePoolChange}
              fullWidth
              sx={ds.toggleGroupSx}
            >
              <ToggleButton value="all">All Pools</ToggleButton>
              <ToggleButton value="luxor">Luxor</ToggleButton>
              <ToggleButton value="braiins">Braiins</ToggleButton>
            </ToggleButtonGroup>
          </Box>

          {/* Date Range */}
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 2 }}>
            <FormControl>
              <InputLabel>Start Date</InputLabel>
              <OutlinedInput
                type="date"
                value={query.startDate}
                onChange={handleStartDateChange}
                label="Start Date"
                inputProps={{ max: query.endDate }}
              />
            </FormControl>
            <FormControl>
              <InputLabel>End Date</InputLabel>
              <OutlinedInput
                type="date"
                value={query.endDate}
                onChange={handleEndDateChange}
                label="End Date"
                inputProps={{ min: query.startDate }}
              />
            </FormControl>
          </Box>

          {/* Transaction Type */}
          <FormControl fullWidth>
            <InputLabel>Transaction Type</InputLabel>
            <Select
              value={query.typeFilter}
              label="Transaction Type"
              onChange={handleTypeChange}
            >
              <MenuItem value="all">All Transactions</MenuItem>
              <MenuItem value="credit">Credits Only</MenuItem>
              <MenuItem value="debit">Debits Only</MenuItem>
            </Select>
          </FormControl>
        </Stack>

        {error && (
          <Alert severity="error" sx={{ mt: 2, ...ds.alertSx("error") }}>
            {error}
          </Alert>
        )}

        {results.warnings.length > 0 && (
          <Alert severity="warning" sx={{ mt: 2, ...ds.alertSx("warning") }}>
            Some transactions could not be loaded:
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {results.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </Box>
          </Alert>
        )}
      </Paper>

      {/* Transactions Table */}
      <Paper elevation={0} sx={ds.listCardSx}>
        <Box sx={{ p: { xs: "16px", sm: "20px 24px" } }}>
          <Typography component="h2" sx={{ ...ds.sectionTitleSx, mb: "12px" }}>
            Transactions
          </Typography>

          {selectedCustomerIds.length === 0 ? (
            <Box sx={{ textAlign: "center", py: 4 }}>
              <ReceiptIcon
                sx={{ fontSize: 40, color: d.inputBorder, mb: 1 }}
                aria-hidden
              />
              <Typography sx={{ color: d.muted, fontSize: 13 }}>
                Please select at least one customer to view transactions
              </Typography>
            </Box>
          ) : results.transactions.length === 0 && !fetching ? (
            <Box sx={{ textAlign: "center", py: 4 }}>
              <ReceiptIcon
                sx={{ fontSize: 40, color: d.inputBorder, mb: 1 }}
                aria-hidden
              />
              <Typography sx={{ color: d.muted, fontSize: 13 }}>
                No transactions found for the selected filters
              </Typography>
            </Box>
          ) : (
            <>
              <Box sx={{ height: 4 }}>{fetching && <LinearProgress />}</Box>
              <TableContainer
                sx={{ opacity: fetching ? 0.6 : 1 }}
                aria-busy={fetching}
              >
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell>
                        <TableSortLabel
                          active={sortField === "customerName"}
                          direction={
                            sortField === "customerName" ? sortOrder : "asc"
                          }
                          onClick={() => handleSort("customerName")}
                        >
                          Customer
                        </TableSortLabel>
                      </TableCell>
                      <TableCell>
                        <TableSortLabel
                          active={sortField === "dateTime"}
                          direction={
                            sortField === "dateTime" ? sortOrder : "asc"
                          }
                          onClick={() => handleSort("dateTime")}
                        >
                          Date & Time
                        </TableSortLabel>
                      </TableCell>
                      <TableCell>
                        <TableSortLabel
                          active={sortField === "pool"}
                          direction={sortField === "pool" ? sortOrder : "asc"}
                          onClick={() => handleSort("pool")}
                        >
                          Pool
                        </TableSortLabel>
                      </TableCell>
                      <TableCell>
                        <TableSortLabel
                          active={sortField === "type"}
                          direction={sortField === "type" ? sortOrder : "asc"}
                          onClick={() => handleSort("type")}
                        >
                          Type
                        </TableSortLabel>
                      </TableCell>
                      <TableCell>Category</TableCell>
                      <TableCell align="right">
                        <TableSortLabel
                          active={sortField === "amount"}
                          direction={sortField === "amount" ? sortOrder : "asc"}
                          onClick={() => handleSort("amount")}
                        >
                          Amount (BTC)
                        </TableSortLabel>
                      </TableCell>
                      <TableCell align="right">
                        <TableSortLabel
                          active={sortField === "amountUsd"}
                          direction={
                            sortField === "amountUsd" ? sortOrder : "asc"
                          }
                          onClick={() => handleSort("amountUsd")}
                        >
                          Amount (USD)
                        </TableSortLabel>
                      </TableCell>
                      <TableCell>TX ID</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {results.transactions.map((tx, index) => (
                      // Pool transaction ids repeat, so the position is added
                      <TableRow key={`${tx.id}-${index}`}>
                        <TableCell>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {tx.customerName}
                          </Typography>
                          <CellNote>{tx.customerEmail}</CellNote>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2">
                            {new Date(tx.date_time).toLocaleString()}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <DaylightStatusPill label={tx.pool} tone="neutral" />
                        </TableCell>
                        <TableCell>
                          <DaylightStatusPill
                            label={
                              tx.transaction_type === "credit"
                                ? "Credit"
                                : "Debit"
                            }
                            tone={
                              tx.transaction_type === "credit"
                                ? "success"
                                : "danger"
                            }
                          />
                        </TableCell>
                        <TableCell>
                          <Typography
                            variant="body2"
                            sx={{ color: "text.secondary" }}
                          >
                            {tx.transaction_category}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          <Typography
                            variant="body2"
                            sx={{
                              fontWeight: 500,
                              fontFamily: "monospace",
                              color:
                                tx.transaction_type === "credit"
                                  ? d.success
                                  : d.danger,
                            }}
                          >
                            {tx.currency_amount.toFixed(8)}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          <Typography
                            variant="body2"
                            sx={{
                              fontWeight: 500,
                              fontFamily: "monospace",
                              color:
                                tx.transaction_type === "credit"
                                  ? d.success
                                  : d.danger,
                            }}
                          >
                            ${tx.usd_equivalent.toFixed(2)}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Typography
                            variant="caption"
                            sx={{
                              color: "text.secondary",
                              display: "block",
                              fontFamily: "monospace",
                              maxWidth: "150px",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                            title={tx.transaction_id}
                          >
                            {tx.transaction_id}
                          </Typography>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>

              {/* Pagination Controls */}
              <Box
                sx={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 1,
                  mt: 2,
                  pt: "10px",
                  borderTop: `1px solid ${d.border}`,
                }}
              >
                <Typography variant="caption" sx={{ color: d.muted }}>
                  {total === 0
                    ? "Loading transactions..."
                    : `Showing ${(page - 1) * pageSize + 1}-${Math.min(page * pageSize, total)} of ${total} transactions`}
                </Typography>

                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                  }}
                >
                  <Pagination
                    count={totalPages}
                    page={page}
                    onChange={(_, next) => handlePageChange(next)}
                    disabled={fetching}
                    size="small"
                    showFirstButton
                    showLastButton
                    sx={{
                      "& .MuiPaginationItem-root": {
                        fontFamily: fonts.body,
                        fontSize: 12.5,
                        color: d.muted,
                        borderRadius: "8px",
                      },
                      "& .MuiPaginationItem-root.Mui-selected": {
                        bgcolor: d.skySoft,
                        color: d.action,
                        fontWeight: 650,
                      },
                    }}
                  />
                </Box>
              </Box>
            </>
          )}
        </Box>
      </Paper>
    </DaylightAdminPage>
  );
}
