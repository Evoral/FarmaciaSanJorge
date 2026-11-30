/** `/cambiar-password` (openspec/specs/contrasena-temporal/spec.md): opts out of pending-steps gate while step 1 is pending. */
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { rutaDelPaso } from "@/shared/auth/pasos";
import { CambiarPasswordForm } from "./cambiar-password-form";

export default async function CambiarPasswordPage() {
  const session = await requireSession({ permitirPasosPendientes: true });
  const [paso] = session.pasosPendientes ?? [];
  if (!paso) redirect("/");
  if (paso !== "cambiar-password") redirect(rutaDelPaso(paso));

  return <CambiarPasswordForm />;
}
