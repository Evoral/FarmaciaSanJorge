/**
 * Layout guard for `/admin/configuracion/precios/**`: `precios.reglas.editar` doubles as section access
 * because there is no separate view permiso.
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";

export default async function PreciosLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (!can(session, "precios.reglas.editar")) {
    redirect("/");
  }

  return <>{children}</>;
}
