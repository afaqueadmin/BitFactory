import { cookies } from "next/headers";
import PortalProvider from "@/components/portal/PortalProvider";
import PortalShell from "@/components/portal/PortalShell";
import { readPortalPrefs } from "@/lib/portal/prefs";

export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <PortalProvider prefs={readPortalPrefs(await cookies())}>
      <PortalShell>{children}</PortalShell>
    </PortalProvider>
  );
}
