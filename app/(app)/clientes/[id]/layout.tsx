/** Layout for `/clientes/[id]/**`: validates opaque UUID (`[id]`, Ley 25.326). */
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { uuid } from "@/shared/validation";

interface PacienteIdLayoutProps {
  children: ReactNode;
  params: Promise<{ id: string }>;
}

export default async function PacienteIdLayout({ children, params }: PacienteIdLayoutProps) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();

  return <>{children}</>;
}
