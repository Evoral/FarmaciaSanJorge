/**
 * Layout guard for `/catalogos/**`: admits any session that can reach at least one nested section from
 * `catalogosSections`. UX only — real authorization lives in each use case.
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { catalogosSections } from "../nav-sections";

export default async function CatalogosLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const links = catalogosSections(session);

  if (links.length === 0) {
    redirect("/");
  }

  return (
    <div className="page list-view">
      {children}
    </div>
  );
}
