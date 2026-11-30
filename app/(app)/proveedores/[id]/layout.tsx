/** Layout for `/proveedores/[id]/**`: validates opaque UUID (`[id]`) before any page runs. */
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { uuid } from "@/shared/validation";

interface ProveedorIdLayoutProps {
  children: ReactNode;
  params: Promise<{ id: string }>;
}

export default async function ProveedorIdLayout({ children, params }: ProveedorIdLayoutProps) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();

  return <>{children}</>;
}
