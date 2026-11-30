/**
 * Layout guard for `/admin/configuracion/farmacia/**`: requires `config.ver` (UX only; editing enforces `config.editar`).
 * Needed because parent layouts admit the union of their sections' permisos.
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";

export default async function FarmaciaLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (!can(session, "config.ver")) {
    redirect("/");
  }

  return <>{children}</>;
}
