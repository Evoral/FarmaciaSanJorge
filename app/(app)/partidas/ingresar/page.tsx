/**
 * `/partidas/ingresar` (M07, FASE 5 point 5.1): alta manual o importación desde el PDF de la factura del proveedor (migration 0062).
 * Reached from the "Nuevo ingreso" button of Partidas (`/partidas`), which owns partida management; `/stock` no longer links here.
 * Existencia inicial lives in its own tab (`/partidas/existencia-inicial`, openspec/changes/planilla-existencia-inicial).
 */
import { redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";
import { listDrogasOpciones } from "@/modules/drogas/application/list-drogas-opciones";
import { listProveedoresOpciones } from "@/modules/proveedores/application/list-proveedores-opciones";
import { listUnidadesVigentesParaDroga } from "@/modules/drogas/application/list-unidades-vigentes";
import { contralorActivoParaAltaDroga } from "@/modules/drogas/application/contralor-activo";
import { IngresarPartida } from "@/modules/stock/ui/ingresar-partida";
import { PageHeader } from "@/shared/ui/page-header";
import { Toaster } from "@/shared/ui/toast";

export default async function IngresarPartidaPage() {
  const session = await requireSession();
  if (!can(session, "stock.partida.ingresar")) {
    redirect("/partidas");
  }

  // "Crear «…»" on a lote: the same alta as /catalogos/drogas, only with `drogas.crear`.
  const puedeCrearProducto = can(session, "drogas.crear");
  const [drogas, proveedores, unidades, contralorActivo] = await Promise.all([
    listDrogasOpciones(),
    listProveedoresOpciones(),
    listUnidadesVigentesParaDroga(),
    puedeCrearProducto ? contralorActivoParaAltaDroga() : Promise.resolve(false),
  ]);
  const opcionesDrogas = drogas.map((droga) => ({
    id: droga.id,
    label: droga.nombre,
    tipoMagnitud: droga.tipoMagnitud,
    clase: droga.clase,
    seDosificaEnUi: droga.seDosificaEnUi,
    admiteConcentracion: droga.admiteConcentracion,
    sinonimos: droga.sinonimos,
  }));
  const opcionesProveedores = proveedores.map((proveedor) => ({ id: proveedor.id, label: proveedor.razonSocial }));
  const opcionesUnidades = unidades.map((unidad) => ({ id: unidad.id, label: `${unidad.nombre} (${unidad.simbolo})`, tipoMagnitud: unidad.tipoMagnitud, simbolo: unidad.simbolo }));

  return (
    <div className="page">
      <PageHeader
        breadcrumbs={[{ label: "Inicio", href: "/" }, { label: "Partidas", href: "/partidas" }, { label: "Nuevo ingreso" }]}
        title="Nuevo ingreso"
        description="Cargá la factura del proveedor a mano o importá su PDF: cada lote se suma al stock como una partida nueva."
      />
      <div className="flex max-w-4xl flex-col gap-6">
        <IngresarPartida
          drogas={opcionesDrogas}
          proveedores={opcionesProveedores}
          puedeCrearProducto={puedeCrearProducto}
          unidades={opcionesUnidades}
          unidadesAltaDroga={unidades}
          contralorActivo={contralorActivo}
        />
      </div>
      {/* The droga alta raises its confirmation as a toast. */}
      <Toaster />
    </div>
  );
}
