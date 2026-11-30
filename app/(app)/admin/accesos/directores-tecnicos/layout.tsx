/**
 * Layout guard for `/admin/accesos/directores-tecnicos/**`: gated on `dt.designar` only (not `dt.cesar`) because all
 * page reads require `dt.designar`. UX only — each use case enforces its own `authorize()`.
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";

export default async function DirectoresTecnicosLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (!can(session, "dt.designar")) {
    redirect("/");
  }

  return <>{children}</>;
}
