/** Layout guard for `/entregas/**`: the `@modal` slot is outside this layout and relies on its own use cases. */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";

export default async function EntregasLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();

  if (!can(session, "entregas.registrar")) {
    redirect("/");
  }

  return children;
}
