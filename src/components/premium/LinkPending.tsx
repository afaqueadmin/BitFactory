"use client";

import { createPortal } from "react-dom";
import { useLinkStatus } from "next/link";

/**
 * Goes inside a menu <Link>. If the next page is not ready at the moment of the
 * click, the item lights up and a thin line runs along the top of the window,
 * so the click is always answered at once.
 */
export default function LinkPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <>
      <span className="bf-pending" aria-hidden="true" />
      {createPortal(
        <div className="bf-pending-line" aria-hidden="true" />,
        document.body,
      )}
    </>
  );
}
