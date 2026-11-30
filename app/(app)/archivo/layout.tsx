/**
 * Layout guard for `/archivo/**`: gated on `archivo.lotes.gestionar` only (not `archivo.destruccion.gestionar`),
 * because all queries underneath require `archivo.lotes.gestionar`.
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";

export default async function ArchivoLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (!can(session, "archivo.lotes.gestionar")) {
    redirect("/");
  }

  return <>{children}</>;
}
