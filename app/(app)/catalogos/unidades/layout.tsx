/**
 * Layout guard for `/catalogos/unidades/**`: `unidades.editar` doubles as section access because there is no
 * dedicated `unidades.ver`.
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";

export default async function UnidadesLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (!can(session, "unidades.editar")) {
    redirect("/");
  }

  return <>{children}</>;
}
