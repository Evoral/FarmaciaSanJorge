/**
 * Outer layout guard for `/admin/**`: admits the union of `accesosSections` and `configuracionSections` so a session
 * reaching only one group (e.g. DT with `precios.reglas.editar`) is not bounced before reaching its nested guard.
 * UX only — real authorization lives in each use case.
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { accesosSections, configuracionSections } from "../nav-sections";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (accesosSections(session).length === 0 && configuracionSections(session).length === 0) {
    redirect("/");
  }

  return <div className="page list-view">{children}</div>;
}
