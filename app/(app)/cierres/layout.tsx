/**
 * Layout guard for `/cierres/**`: admits anyone reaching a tab in `gestionDtSections` or holding `cierres.reporte`
 * (for `/cierres/reporte`). UX only — real authorization lives in each use case.
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";
import { gestionDtSections } from "../nav-sections";

export default async function GestionDtLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (gestionDtSections(session).length === 0 && !can(session, "cierres.reporte")) {
    redirect("/");
  }

  return <>{children}</>;
}
