/**
 * `/cuenta` (openspec/specs/cuentas-de-sector/spec.md): Administrador-only accounts have no PIN; cuentas de sector
 * have neither PIN nor self-service password change.
 */
import { Info } from "lucide-react";
import { requireSession } from "@/shared/auth/session";
import { metodosConCredencial } from "@/modules/auth/application/verificacion/credenciales-usuario";
import { metodosVerificacionHabilitados } from "@/modules/auth/application/verificacion/metodos-habilitados";
import { PageHeader } from "@/shared/ui/page-header";
import { CuentaForms } from "./cuenta-forms";

export default async function CuentaPage() {
  const session = await requireSession();
  const breadcrumbs = [{ label: "Inicio", href: "/" }, { label: "Mi cuenta" }];

  if (session.sector) {
    return (
      <div className="page">
        <PageHeader breadcrumbs={breadcrumbs} title="Mi cuenta" description="Cuenta de sector: una sesión compartida por el puesto de trabajo." />
        <p role="note" className="alert alert-info max-w-2xl">
          <Info aria-hidden />
          <span>
            Esta cuenta no tiene PIN ni cambia su contraseña: cada empleado se identifica con su propio PIN en las acciones que lo piden. La contraseña la define un
            Administrador desde Usuarios.
          </span>
        </p>
      </div>
    );
  }

  const mostrarPin = !session.soloAdministrador;
  const [credenciales, metodosHabilitados] = mostrarPin
    ? await Promise.all([metodosConCredencial(), metodosVerificacionHabilitados()])
    : [[], []];

  return (
    <div className="page">
      <PageHeader
        breadcrumbs={breadcrumbs}
        title="Mi cuenta"
        description={mostrarPin ? "Tu contraseña y tus métodos de verificación para confirmar acciones." : "Tu contraseña para confirmar acciones."}
      />

      <CuentaForms mostrarPin={mostrarPin} credenciales={credenciales} metodosHabilitados={metodosHabilitados} />
    </div>
  );
}
