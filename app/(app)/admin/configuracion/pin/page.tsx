/** `/admin/configuracion/pin` (openspec/specs/cuentas-de-sector/spec.md). */
import { Info } from "lucide-react";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";
import { listAccionesConPin } from "@/modules/operadores/application/list-acciones-con-pin";
import { listMetodosVerificacion } from "@/modules/operadores/application/list-metodos-verificacion";
import { AccionesConPinForm } from "@/modules/operadores/ui/acciones-con-pin-form";
import { MetodosVerificacionForm } from "@/modules/operadores/ui/metodos-verificacion-form";
import { PageHeader } from "@/shared/ui/page-header";
import { configuracionSections } from "../../../nav-sections";
import { SectionTabs } from "../../../section-tabs";

export default async function PinPorAccionPage() {
  const session = await requireSession();
  const [acciones, metodos] = await Promise.all([listAccionesConPin(), listMetodosVerificacion()]);
  const disabled = !can(session, "config.editar");

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Inicio", href: "/" }, { label: "Configuración" }, { label: "Verificación" }]}
        title="Verificación"
        description="En las cuentas de sector (una sesión compartida por puesto de trabajo), elegí con qué métodos y en qué acciones se identifica el empleado."
      />

      <SectionTabs ariaLabel="Secciones de configuración" links={configuracionSections(session)} />

      <p role="note" className="alert alert-info mb-6 max-w-4xl">
        <Info aria-hidden />
        <span>
          Una acción <b>con PIN</b> queda registrada a nombre del empleado que se identificó, y solo se permite si ese empleado tiene el permiso en sus propios roles. Una acción{" "}
          <b>sin PIN</b> queda a nombre de la cuenta del sector. No cambia nada para quien entra con su usuario personal.
        </span>
      </p>

      <section aria-labelledby="metodos-heading" className="mb-8 max-w-4xl">
        <h2 id="metodos-heading" className="mb-1 text-base font-semibold text-zinc-900">
          Métodos de verificación
        </h2>
        <p className="mb-3 text-[0.8125rem] text-zinc-600">
          El PIN está siempre habilitado. Activá métodos adicionales si la farmacia cuenta con el lector correspondiente; las credenciales ya registradas se conservan aunque desactives el método.
        </p>
        <MetodosVerificacionForm metodos={metodos} disabled={disabled} />
      </section>

      <section aria-labelledby="acciones-heading" className="max-w-4xl">
        <h2 id="acciones-heading" className="mb-3 text-base font-semibold text-zinc-900">
          PIN por acción
        </h2>
        <AccionesConPinForm acciones={acciones} disabled={disabled} />
      </section>
    </>
  );
}
