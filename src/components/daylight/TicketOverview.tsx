"use client";

/** Ticket counts and, when the FAQ has entries, quick answers. */

import React from "react";
import { Box, Typography } from "@mui/material";
import MarkChatUnreadOutlinedIcon from "@mui/icons-material/MarkChatUnreadOutlined";
import PendingActionsOutlinedIcon from "@mui/icons-material/PendingActionsOutlined";
import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import Link from "next/link";
import StatCard from "@/components/daylight/StatCard";
import { FAQ_CATEGORIES } from "@/lib/faq";
import { focusRing, useDaylight } from "@/lib/daylight";

export default function TicketOverview({
  tickets,
  loading,
  failed,
}: {
  tickets: { status: string }[];
  loading: boolean;
  failed: boolean;
}) {
  const { d } = useDaylight();
  const count = (...statuses: string[]) =>
    failed ? "—" : tickets.filter((t) => statuses.includes(t.status)).length;
  const answers = FAQ_CATEGORIES.flatMap((c) => c.items).slice(0, 4);

  return (
    <>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "minmax(0, 1fr)",
            sm: "repeat(3, minmax(0, 1fr))",
          },
          gap: { xs: "10px", sm: "16px" },
          my: { xs: "14px", sm: "18px" },
        }}
      >
        <StatCard
          title="Waiting for your reply"
          value={count("WAITING_ON_CUSTOMER")}
          tone="amber"
          icon={<MarkChatUnreadOutlinedIcon />}
          isLoading={loading}
        />
        <StatCard
          title="Open · we're on it"
          value={count("OPEN", "IN_PROGRESS")}
          tone="sky"
          icon={<PendingActionsOutlinedIcon />}
          isLoading={loading}
        />
        <StatCard
          title="Solved"
          value={count("RESOLVED", "CLOSED")}
          tone="mint"
          icon={<TaskAltOutlinedIcon />}
          isLoading={loading}
        />
      </Box>

      {answers.length > 0 && (
        <Box component="section" aria-label="Quick answers" sx={{ mb: "18px" }}>
          <Typography component="h2" className="bf-eyebrow">
            Quick answers
          </Typography>
          {answers.map((item) => (
            <Box
              key={item.id}
              component={Link}
              href={`/faq#${item.id}`}
              sx={{
                display: "flex",
                alignItems: "center",
                minHeight: 48,
                px: "14px",
                mb: "8px",
                border: `1px solid ${d.border}`,
                borderRadius: "12px",
                bgcolor: d.surface,
                color: d.text,
                fontSize: 13.5,
                textDecoration: "none",
                "&:hover": { bgcolor: d.hover },
                "&:focus-visible": focusRing(d.action),
              }}
            >
              {item.question}
            </Box>
          ))}
        </Box>
      )}
    </>
  );
}
