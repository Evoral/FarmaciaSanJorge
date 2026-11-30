/**
 * Layout guard for `/admin/accesos/**`: admits a session that can reach at least one tab from `accesosSections`.
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { accesosSections } from "../../nav-sections";

export default async function AccesosLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const links = accesosSections(session);

  if (links.length === 0) {
    redirect("/");
  }

  return <>{children}</>;
}
