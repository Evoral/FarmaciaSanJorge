"use client";

/** Fixed-size pending bar rendered inside a `<Link>` (no layout shift). */
import { useLinkStatus } from "next/link";

export function LinkPending() {
  const { pending } = useLinkStatus();
  return <span aria-hidden className={`link-pending${pending ? " is-pending" : ""}`} />;
}
