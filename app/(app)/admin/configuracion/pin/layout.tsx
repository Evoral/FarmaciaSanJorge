/**
 * Layout guard for `/admin/configuracion/pin/**` (openspec/specs/cuentas-de-sector/spec.md):
 * requires `config.ver` (UX only; editing enforces `config.editar`).
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";

export default async function PinPorAccionLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (!can(session, "config.ver")) {
    redirect("/");
  }

  return <>{children}</>;
}
