/** Layout guard for `/auditoria`: UX only — `listRegistroAuditoriaQuery` enforces `auditoria.ver`. */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";

export default async function AuditoriaLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (!can(session, "auditoria.ver")) {
    redirect("/");
  }

  return <div className="page list-view">{children}</div>;
}
