/** Layout guard for `/recetas/**`: `recetas.crear` is the broadest recetas permiso. */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";

export default async function RecetasLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (!can(session, "recetas.crear")) {
    redirect("/");
  }

  return <>{children}</>;
}
