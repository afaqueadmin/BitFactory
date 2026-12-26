"use client";

import React from "react";
import { Box } from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import RelationshipManagerCard from "@/components/daylight/RelationshipManagerCard";
import { PageHeader, PrimaryButton } from "@/components/portal/ui";
import TicketListTable from "@/components/tickets/TicketListTable";
import { isCustomerRole } from "@/lib/customerRoles";
import { useTickets } from "@/lib/hooks/useTickets";
import { useUser } from "@/lib/hooks/useUser";

export default function SupportPage() {
  const { tickets, loading, error } = useTickets();
  const { user } = useUser();

  return (
    <Box sx={{ maxWidth: 1480, mx: "auto" }}>
      <PageHeader
        title="My tickets"
        subtitle="Track your requests, or raise a new one."
        actions={
          <PrimaryButton href="/support/new" startIcon={<AddRoundedIcon />}>
            New ticket
          </PrimaryButton>
        }
      />
      <RelationshipManagerCard />
      <TicketListTable
        tickets={tickets}
        loading={loading}
        error={error}
        detailBasePath="/support"
        showRaisedBy
        showPriority={!isCustomerRole(user?.role)}
        daylight
      />
    </Box>
  );
}
