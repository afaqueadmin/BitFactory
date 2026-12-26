/** Client portal display preferences, kept in cookies so the server render
 * already matches them. Separate from the app-wide `darkMode` cookie. */
export const PORTAL_COOKIES = {
  theme: "portalTheme",
  animations: "portalAnimations",
  snow: "portalSnow",
  sound: "portalSound",
} as const;

export interface PortalPrefs {
  darkMode: boolean;
  animations: boolean;
  snow: boolean;
  sound: boolean;
}

export function readPortalPrefs(store: {
  get: (name: string) => { value: string } | undefined;
}): PortalPrefs {
  return {
    darkMode: store.get(PORTAL_COOKIES.theme)?.value !== "light",
    animations: store.get(PORTAL_COOKIES.animations)?.value !== "off",
    snow: store.get(PORTAL_COOKIES.snow)?.value !== "off",
    sound: store.get(PORTAL_COOKIES.sound)?.value === "on",
  };
}
