/**
 * Layout guard for `/admin/configuracion/**`: admits a session that can reach at least one tab from
 * `configuracionSections` (`config.ver`, or `precios.reglas.editar` for Reglas de precio).
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { configuracionSections } from "../../nav-sections";

export default async function ConfiguracionLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const links = configuracionSections(session);

  if (links.length === 0) {
    redirect("/");
  }

  return <>{children}</>;
}
