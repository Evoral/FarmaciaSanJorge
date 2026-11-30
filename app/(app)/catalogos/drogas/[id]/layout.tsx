/**
 * Layout for `/catalogos/drogas/[id]/**`: validates UUID so malformed ids 404 before the use case.
 * Layouts and pages render independently, so the Historial page repeats this check.
 */
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { uuid } from "@/shared/validation";

interface DrogaIdLayoutProps {
  children: ReactNode;
  params: Promise<{ id: string }>;
}

export default async function DrogaIdLayout({ children, params }: DrogaIdLayoutProps) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();

  return <>{children}</>;
}
