"use client";

/** New Ticket: pick a topic, then fill in only what that topic needs. */

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Alert,
  Box,
  CircularProgress,
  MenuItem,
  Skeleton,
  TextField,
} from "@mui/material";
import MemoryOutlinedIcon from "@mui/icons-material/MemoryOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import SpeedOutlinedIcon from "@mui/icons-material/SpeedOutlined";
import ManageAccountsOutlinedIcon from "@mui/icons-material/ManageAccountsOutlined";
import ChatBubbleOutlineRoundedIcon from "@mui/icons-material/ChatBubbleOutlineRounded";
import CheckCircleOutlineRoundedIcon from "@mui/icons-material/CheckCircleOutlineRounded";
import ConfirmationNumberOutlinedIcon from "@mui/icons-material/ConfirmationNumberOutlined";
import { useQuery } from "@tanstack/react-query";
import { TicketStatusBadge } from "@/components/tickets/TicketBadges";
import {
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  PrimaryButton,
  QuietButton,
  SectionLabel,
} from "@/components/portal/ui";
import {
  TICKET_PRIORITIES,
  TICKET_PRIORITY_LABELS,
} from "@/lib/constants/tickets";
import { isReadOnlyRole } from "@/lib/customerRoles";
import { focusRing, useDaylight } from "@/lib/daylight";
import { formatValue } from "@/lib/helpers/formatValue";
import { useCreateTicket, useTickets } from "@/lib/hooks/useTickets";
import { useUser } from "@/lib/hooks/useUser";

const TOPICS = [
  {
    id: "HARDWARE_MINER",
    label: "Miner hardware",
    hint: "Offline, faulty or needs repair",
    icon: <MemoryOutlinedIcon />,
  },
  {
    id: "POOL_HASHRATE",
    label: "Pool & hashrate",
    hint: "Low hashrate or pool settings",
    icon: <SpeedOutlinedIcon />,
  },
  {
    id: "BILLING_INVOICE",
    label: "Billing",
    hint: "Invoices, payments and balance",
    icon: <ReceiptLongOutlinedIcon />,
  },
  {
    id: "ACCOUNT",
    label: "Account",
    hint: "Login, security and details",
    icon: <ManageAccountsOutlinedIcon />,
  },
  {
    id: "OTHER",
    label: "Something else",
    hint: "Any other question",
    icon: <ChatBubbleOutlineRoundedIcon />,
  },
] as const;

type TopicId = (typeof TOPICS)[number]["id"];
type Field = "topic" | "miner" | "subject" | "message";

const EMPTY = {
  subject: "",
  message: "",
  minerId: "",
  invoiceId: "",
  onBehalfOf: "",
  priority: "NORMAL",
};

async function fetchList<T>(url: string, key: string): Promise<T[]> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error("Request failed");
  return (await res.json())[key] ?? [];
}

export default function NewTicketPage() {
  const { d } = useDaylight();
  const { user } = useUser();
  const createTicket = useCreateTicket();
  const formRef = useRef<HTMLFormElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  const [topic, setTopic] = useState<TopicId | "">("");
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [created, setCreated] = useState<{ id: string; subject: string }>();

  const isFranchisee = user?.role === "FRANCHISEE";
  // The API requires a miner for these two topics.
  const minerRequired = topic === "HARDWARE_MINER" || topic === "POOL_HASHRATE";
  const showMiner = minerRequired || topic === "OTHER";
  const customerId = form.onBehalfOf || user?.id || "";

  const customers = useQuery({
    queryKey: ["portal", "ticket-customers"],
    queryFn: () =>
      fetchList<{ id: string; name: string | null; email: string }>(
        "/api/franchise/customers",
        "users",
      ),
    enabled: isFranchisee,
  });
  const miners = useQuery({
    queryKey: ["portal", "ticket-miners", customerId],
    queryFn: () =>
      fetchList<{ id: string; name: string }>(
        isFranchisee
          ? `/api/miners/user?customerId=${customerId}`
          : "/api/miners/user",
        "miners",
      ),
    enabled: showMiner && !!customerId,
  });
  const invoices = useQuery({
    queryKey: ["portal", "ticket-invoices", customerId],
    queryFn: () =>
      fetchList<{ id: string; invoiceNumber: string; totalAmount: string }>(
        `/api/accounting/invoices?customerId=${customerId}&limit=100`,
        "invoices",
      ),
    enabled: topic === "BILLING_INVOICE" && !!customerId,
  });

  useEffect(() => {
    if (created) doneRef.current?.focus();
  }, [created]);

  const update = (patch: Partial<typeof EMPTY>, field?: Field) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if (field) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const pickTopic = (id: TopicId) => {
    setTopic(id);
    setErrors({});
    update({ minerId: "", invoiceId: "" });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Partial<Record<Field, string>> = {};
    if (!topic) next.topic = "Choose a topic to continue";
    if (minerRequired && !form.minerId)
      next.miner = "Choose the miner this is about";
    if (!form.subject.trim()) next.subject = "Add a short subject";
    if (!form.message.trim()) next.message = "Tell us what’s happening";
    setErrors(next);
    const first = (["topic", "miner", "subject", "message"] as const).find(
      (f) => next[f],
    );
    if (first) {
      formRef.current
        ?.querySelector<HTMLElement>(
          `[data-field="${first}"] :is(input:not([aria-hidden]), textarea:not([aria-hidden]), [role=combobox])`,
        )
        ?.focus();
      return;
    }
    try {
      const result = await createTicket.mutateAsync({
        subject: form.subject.trim(),
        category: topic,
        message: form.message.trim(),
        priority: isFranchisee ? form.priority : undefined,
        minerId: form.minerId || undefined,
        invoiceId: form.invoiceId || undefined,
        onBehalfOfUserId: form.onBehalfOf || undefined,
      });
      setCreated({ id: result.data.id, subject: result.data.subject });
    } catch {
      // createTicket.error is shown above the submit button.
    }
  };

  const startAgain = () => {
    setCreated(undefined);
    setTopic("");
    setForm(EMPTY);
    createTicket.reset();
  };

  if (isReadOnlyRole(user?.role)) {
    return (
      <Card>
        <EmptyState title="View-only account">
          This account can’t raise support tickets.
        </EmptyState>
      </Card>
    );
  }

  return (
    <Box sx={{ maxWidth: 1280, mx: "auto" }}>
      <PageHeader
        title="New ticket"
        subtitle="Pick a topic and we’ll ask only for what we need."
      />
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "minmax(0,1fr)",
            lg: "minmax(0,1fr) 340px",
          },
          gap: { xs: "18px", md: "24px" },
          alignItems: "start",
        }}
      >
        {created ? (
          <Card>
            <Box
              ref={doneRef}
              tabIndex={-1}
              role="status"
              sx={{ outline: "none" }}
            >
              <EmptyState
                icon={<CheckCircleOutlineRoundedIcon />}
                title="Ticket sent"
                action={
                  <Box
                    sx={{
                      display: "flex",
                      flexWrap: "wrap",
                      justifyContent: "center",
                      gap: "12px",
                    }}
                  >
                    <PrimaryButton href={`/support/${created.id}`}>
                      View ticket
                    </PrimaryButton>
                    <QuietButton onClick={startAgain}>
                      Raise another
                    </QuietButton>
                  </Box>
                }
              >
                “{created.subject}” is with our support team. Replies will
                appear on the ticket.
              </EmptyState>
            </Box>
          </Card>
        ) : (
          <Card sx={{ p: { xs: "20px 18px", sm: "30px" } }}>
            <form ref={formRef} onSubmit={submit} noValidate>
              <Box
                component="fieldset"
                data-field="topic"
                aria-describedby={errors.topic ? "topic-error" : undefined}
                sx={{ border: 0, m: 0, p: 0, minWidth: 0 }}
              >
                <legend style={{ padding: 0 }}>
                  <SectionLabel component="span">Topic</SectionLabel>
                </legend>
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: {
                      xs: "1fr 1fr",
                      sm: "repeat(3, 1fr)",
                      xl: "repeat(5, 1fr)",
                    },
                    gap: "12px",
                    mt: "14px",
                  }}
                >
                  {TOPICS.map((t) => {
                    const active = topic === t.id;
                    return (
                      <Box
                        key={t.id}
                        component="label"
                        sx={{
                          position: "relative",
                          p: "16px",
                          borderRadius: "14px",
                          border: `1px solid ${active ? d.action : d.border}`,
                          bgcolor: active ? d.skySoft : "transparent",
                          boxShadow: active
                            ? "0 0 24px rgba(0,85,170,.30)"
                            : "none",
                          cursor: "pointer",
                          transition: "background-color .2s, border-color .2s",
                          "&:hover": {
                            borderColor: d.action,
                            bgcolor: active ? d.skySoft : d.hover,
                          },
                          "&:has(input:focus-visible)": focusRing(d.action),
                          "& svg": { fontSize: 24, color: d.action },
                        }}
                      >
                        <input
                          type="radio"
                          name="topic"
                          value={t.id}
                          checked={active}
                          onChange={() => pickTopic(t.id)}
                          style={{
                            position: "absolute",
                            inset: 0,
                            opacity: 0,
                            cursor: "pointer",
                          }}
                        />
                        {t.icon}
                        <Box sx={{ mt: "10px", fontSize: 14, fontWeight: 600 }}>
                          {t.label}
                        </Box>
                        <Box sx={{ mt: "3px", fontSize: 12.5, color: d.muted }}>
                          {t.hint}
                        </Box>
                      </Box>
                    );
                  })}
                </Box>
                {errors.topic && (
                  <Box
                    id="topic-error"
                    role="alert"
                    sx={{ mt: "10px", fontSize: 13, color: d.danger }}
                  >
                    {errors.topic}
                  </Box>
                )}
              </Box>

              {topic && (
                <Box sx={{ display: "grid", gap: "20px", mt: "28px" }}>
                  {isFranchisee && (
                    <TextField
                      select
                      label="Raising this for"
                      value={form.onBehalfOf}
                      onChange={(e) =>
                        update({
                          onBehalfOf: e.target.value,
                          minerId: "",
                          invoiceId: "",
                        })
                      }
                      slotProps={{
                        select: { displayEmpty: true },
                        inputLabel: { shrink: true },
                      }}
                    >
                      <MenuItem value="">Myself</MenuItem>
                      {(customers.data ?? []).map((c) => (
                        <MenuItem key={c.id} value={c.id}>
                          {c.name || c.email}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}

                  {showMiner && (
                    <TextField
                      select
                      data-field="miner"
                      label={minerRequired ? "Miner" : "Miner (optional)"}
                      required={minerRequired}
                      value={form.minerId}
                      disabled={miners.isLoading}
                      onChange={(e) =>
                        update({ minerId: e.target.value }, "miner")
                      }
                      error={!!errors.miner || miners.isError}
                      helperText={
                        errors.miner ??
                        (miners.isLoading
                          ? "Loading your miners…"
                          : miners.isError
                            ? "We couldn’t load your miners. Refresh the page, or choose “Something else”."
                            : miners.data?.length === 0
                              ? "No miners on this account. Choose “Something else” instead."
                              : "So support can see the right machine straight away")
                      }
                    >
                      {!minerRequired && <MenuItem value="">None</MenuItem>}
                      {(miners.data ?? []).map((m) => (
                        <MenuItem key={m.id} value={m.id}>
                          {m.name}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}

                  {topic === "BILLING_INVOICE" && (
                    <TextField
                      select
                      label="Invoice (optional)"
                      value={form.invoiceId}
                      disabled={invoices.isLoading}
                      onChange={(e) => update({ invoiceId: e.target.value })}
                      helperText={
                        invoices.isError
                          ? "We couldn’t load your invoices. You can still send the ticket."
                          : "Link the invoice you’re asking about"
                      }
                    >
                      <MenuItem value="">None</MenuItem>
                      {(invoices.data ?? []).map((inv) => (
                        <MenuItem key={inv.id} value={inv.id}>
                          {inv.invoiceNumber} ·{" "}
                          {formatValue(Number(inv.totalAmount), "currency")}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}

                  {isFranchisee && (
                    <TextField
                      select
                      label="Priority"
                      value={form.priority}
                      onChange={(e) => update({ priority: e.target.value })}
                    >
                      {TICKET_PRIORITIES.map((p) => (
                        <MenuItem key={p} value={p}>
                          {TICKET_PRIORITY_LABELS[p]}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}

                  <TextField
                    data-field="subject"
                    label="Subject"
                    required
                    value={form.subject}
                    onChange={(e) =>
                      update({ subject: e.target.value }, "subject")
                    }
                    error={!!errors.subject}
                    helperText={errors.subject}
                    slotProps={{ htmlInput: { maxLength: 200 } }}
                  />
                  <TextField
                    data-field="message"
                    label="Description"
                    required
                    multiline
                    minRows={5}
                    value={form.message}
                    onChange={(e) =>
                      update({ message: e.target.value }, "message")
                    }
                    error={!!errors.message}
                    helperText={
                      errors.message ?? `${form.message.length} / 5000`
                    }
                    slotProps={{ htmlInput: { maxLength: 5000 } }}
                  />

                  {createTicket.isError && (
                    <Alert severity="error">
                      {createTicket.error.message}. Your text is still here, so
                      you can try again.
                    </Alert>
                  )}
                </Box>
              )}

              <Box
                sx={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "flex-end",
                  gap: "12px",
                  mt: "28px",
                }}
              >
                <QuietButton href="/support">Cancel</QuietButton>
                <PrimaryButton
                  type="submit"
                  disabled={createTicket.isPending}
                  startIcon={
                    createTicket.isPending && (
                      <CircularProgress size={16} color="inherit" />
                    )
                  }
                >
                  {createTicket.isPending ? "Sending…" : "Send ticket"}
                </PrimaryButton>
              </Box>
            </form>
          </Card>
        )}

        <RecentTickets />
      </Box>
    </Box>
  );
}

function RecentTickets() {
  const { d } = useDaylight();
  const { tickets, loading, error, refetch } = useTickets();
  return (
    <Card>
      <Box sx={{ p: "22px 22px 12px" }}>
        <SectionLabel component="h2">Recent tickets</SectionLabel>
      </Box>
      {loading ? (
        <Box sx={{ px: "22px", pb: "18px" }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={56} />
          ))}
        </Box>
      ) : error ? (
        <ErrorState onRetry={() => refetch()} />
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={<ConfirmationNumberOutlinedIcon />}
          title="No tickets yet"
        />
      ) : (
        <>
          {tickets.slice(0, 5).map((t) => (
            <Box
              key={t.id}
              component={Link}
              href={`/support/${t.id}`}
              sx={{
                display: "block",
                px: "22px",
                py: "14px",
                borderTop: `1px solid ${d.border}`,
                color: d.text,
                textDecoration: "none",
                transition: "background-color .2s",
                "&:hover": { bgcolor: d.hover },
                "&:focus-visible": {
                  ...focusRing(d.action),
                  outlineOffset: "-3px",
                },
              }}
            >
              <Box
                sx={{
                  fontSize: 13.5,
                  fontWeight: 500,
                  overflowWrap: "anywhere",
                }}
              >
                {t.subject}
              </Box>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 1,
                  mt: "8px",
                  fontSize: 12,
                  color: d.muted,
                }}
              >
                <TicketStatusBadge status={t.status} daylight />
                {new Date(t.updatedAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })}
              </Box>
            </Box>
          ))}
          <Box sx={{ p: "14px 22px 20px", borderTop: `1px solid ${d.border}` }}>
            <QuietButton href="/support" fullWidth>
              All tickets
            </QuietButton>
          </Box>
        </>
      )}
    </Card>
  );
}
