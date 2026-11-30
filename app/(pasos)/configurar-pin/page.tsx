/** `/configurar-pin` (openspec/specs/contrasena-temporal/spec.md): opts out of pending-steps gate while step 2 is pending. */
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { rutaDelPaso } from "@/shared/auth/pasos";
import { ConfigurarPinForm } from "./configurar-pin-form";

export default async function ConfigurarPinPage() {
  const session = await requireSession({ permitirPasosPendientes: true });
  const [paso] = session.pasosPendientes ?? [];
  if (!paso) redirect("/");
  if (paso !== "configurar-pin") redirect(rutaDelPaso(paso));

  return <ConfigurarPinForm />;
}
