"use client";

// Back-fills the ons-owner cookie on devices that already hold the write key, so `/` (middleware.ts)
// sends the owner straight to This Week. The cookie picks the landing page only; it grants nothing.
import { useEffect } from "react";
import { hasWriteKey } from "@/lib/api";
import { OWNER_COOKIE, setOwnerCookie } from "@/lib/style";

export function OwnerCookie() {
  useEffect(() => {
    if (hasWriteKey() && !document.cookie.split(";").some((c) => c.trim() === `${OWNER_COOKIE}=1`)) setOwnerCookie();
  }, []);
  return null;
}
