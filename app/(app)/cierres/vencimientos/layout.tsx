/** Layout guard for `/cierres/vencimientos`: requires `cierres.ver` and `stock.ver` to match `gestionDtSections`. */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";

export default async function VencimientosLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (!can(session, "cierres.ver") || !can(session, "stock.ver")) {
    redirect("/");
  }

  return <>{children}</>;
}
