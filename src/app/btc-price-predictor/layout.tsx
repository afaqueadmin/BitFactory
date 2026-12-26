import { cookies } from "next/headers";
import PortalProvider from "@/components/portal/PortalProvider";
import { readPortalPrefs } from "@/lib/portal/prefs";

export default async function PortalThemeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <PortalProvider prefs={readPortalPrefs(await cookies())}>
      {children}
    </PortalProvider>
  );
}
