/** Layout guard for `/clientes/**`: health-adjacent data gated strictly on `pacientes.gestionar`. */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";

export default async function PacientesLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (!can(session, "pacientes.gestionar")) {
    redirect("/");
  }

  return <div className="page">{children}</div>;
}
