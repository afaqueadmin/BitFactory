import React from "react";
import logo from "../../../public/BitfactoryLogo.webp";
import logoOnDark from "@/assets/logo-on-dark.webp";
import { useDaylight } from "@/lib/daylight";

/** Where the artwork sits inside the 500 x 250 logo file. */
const ART = { x: 5, y: 67, w: 474, h: 112 };

/** The BitFactory logo without its empty margins; in dark mode the navy half
 *  is white. */
export default function BrandLogo({
  width = 158,
  label = "BitFactory Logo",
}: {
  width?: number;
  label?: string;
}) {
  const { darkMode } = useDaylight();
  const scale = width / ART.w;
  return (
    <span
      role="img"
      aria-label={label}
      style={{
        display: "block",
        flex: "none",
        width,
        height: ART.h * scale,
        backgroundImage: `url(${(darkMode ? logoOnDark : logo).src})`,
        backgroundRepeat: "no-repeat",
        backgroundSize: `${500 * scale}px ${250 * scale}px`,
        backgroundPosition: `${-ART.x * scale}px ${-ART.y * scale}px`,
      }}
    />
  );
}
