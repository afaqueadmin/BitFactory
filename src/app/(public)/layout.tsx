"use client";

import React from "react";
import ForceLightTheme from "@/components/ForceLightTheme";
import ArcticScope from "@/components/premium/ArcticScope";
import MachineRoom from "@/components/premium/MachineRoom";

// Public pages (login, reset-password) are always light.
export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ForceLightTheme>
      <ArcticScope>
        <MachineRoom>{children}</MachineRoom>
      </ArcticScope>
    </ForceLightTheme>
  );
}
