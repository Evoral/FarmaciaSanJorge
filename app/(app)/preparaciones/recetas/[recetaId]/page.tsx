/**
 * `/preparaciones/recetas/[recetaId]` (openspec/specs/reserva-stock-preparacion/spec.md,
 * openspec/specs/pesada-real/spec.md): static `recetas` segment so it never collides with `/preparaciones/[id]`.
 * A taken `PREPARADA` receta stays in the workspace (read-only) so etiquetas can be printed and reprinted.
 */
import { createHash } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";
import { ValidationError } from "@/shared/errors";
import { getTomaReceta } from "@/modules/preparaciones/application/get-toma-receta";
import { getConfirmacionDeFicha } from "@/modules/preparaciones/application/get-confirmacion-de-ficha";
import type { RecetaDeToma } from "@/modules/preparaciones/application/get-toma-receta";
import {
  ESTADOS_RECETA_EN_LABORATORIO,
  ESTADOS_RECETA_VISIBLES_EN_TOMA,
  HREF_EN_CURSO,
  PARAM_IMPRIMIR,
  estadoItemToma,
  etiquetaProgreso,
  hrefToma,
  itemsSinReserva,
} from "@/modules/preparaciones/domain/toma";
import { BorradorRecetaProvider, EdicionRecetaDesplegable, RecetaFormToma } from "@/modules/preparaciones/ui/borrador-receta";
import { CancelarTomaForm } from "@/modules/preparaciones/ui/cancelar-toma-form";
import { FichasDeItemsNuevos } from "@/modules/preparaciones/ui/fichas-borrador";
import { EtiquetasDeReceta } from "@/modules/preparaciones/ui/reserva-acciones";
import { listDtParaPerdida } from "@/modules/preparaciones/application/list-dt-para-perdida";
import { getHojaParaImprimir } from "@/modules/etiqueta-tamanos/application/get-hoja-para-imprimir";
import { listTamanosParaImprimir } from "@/modules/etiqueta-tamanos/application/list-tamanos-para-imprimir";
import { getIncluirExcipientesParaGenerar } from "@/modules/etiqueta-tamanos/application/get-incluir-excipientes";
import { getFondoEtiquetaParaImprimir } from "@/modules/etiqueta-tamanos/application/get-fondo-etiqueta";
import { colorFondoEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-fondo";
import { HOJA_PREDETERMINADA } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import { ItemToma, nombreDeItem, type AccionesDeItem } from "@/modules/preparaciones/ui/toma/item-toma";
import { getReceta } from "@/modules/recetas/application/get-receta";
import { listUnidadesParaReceta } from "@/modules/recetas/application/list-unidades-para-receta";
import { PARAM_AVISO, PARAM_GUARDADA, decodificarAvisos } from "@/modules/recetas/domain/avisos-generacion";
import { ORIGEN_RECETA_LABELS, esEstadoEditable } from "@/modules/recetas/domain/receta";
import { AvisosGeneracion } from "@/modules/recetas/ui/avisos-generacion";
import { inicialDesdeReceta } from "@/modules/recetas/ui/receta-form-inicial";
import { etiquetaDe } from "@/shared/labels/enum-labels";
import { formatFecha, formatFechaHora } from "@/shared/format/fecha";
import { StatusBadge } from "@/shared/ui/status-badge";
import { PageHeader } from "@/shared/ui/page-header";
import { Avatar } from "@/shared/ui/avatar";
import { Toaster } from "@/shared/ui/toast";
import { ArrowLeft, Stethoscope } from "lucide-react";

interface TomaRecetaPageProps {
  params: Promise<{ recetaId: string }>;
  /** `aviso`/`guardada`: after saving the embedded edit form (codes only -- modules/recetas/domain/avisos-generacion.ts). */
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function leerReceta(recetaId: string): Promise<RecetaDeToma> {
  let receta: RecetaDeToma | null;
  try {
    receta = await getTomaReceta(recetaId);
  } catch (error) {
    // A malformed id in the URL.
    if (error instanceof ValidationError) notFound();
    throw error;
  }
  if (!receta) notFound();
  return receta;
}

export default async function TomaRecetaPage({ params, searchParams }: TomaRecetaPageProps) {
  const session = await requireSession();
  const { recetaId } = await params;
  const receta = await leerReceta(recetaId);

  if (!ESTADOS_RECETA_VISIBLES_EN_TOMA.has(receta.estado)) redirect(`/recetas/${receta.id}`);
  // A PREPARADA receta nobody took was prepared elsewhere: its detail page, like any other that left the lab.
  if (!receta.tomadaPorId) redirect(ESTADOS_RECETA_EN_LABORATORIO.has(receta.estado) ? "/preparaciones" : `/recetas/${receta.id}`);

  const sp = await searchParams;
  const avisos = decodificarAvisos(sp[PARAM_AVISO], receta.items.length);
  const guardada = sp[PARAM_GUARDADA] === "1";
  const abrirImprimir = sp[PARAM_IMPRIMIR] === "1";

  // /recetas/[id]/editar's own gates: the /recetas layout and getReceta need `recetas.crear`.
  // A live preparación (a reserva de stock) blocks editing even while the receta is still PENDIENTE_PREPARACION.
  const puedeEditar =
    can(session, "recetas.editar") && can(session, "recetas.crear") && esEstadoEditable(receta.estado) && receta.items.every((item) => item.preparacion === null);
  const edicion = puedeEditar ? await datosEdicion(receta.id) : null;
  const puedeGenerarFicha = can(session, "fichas.generar");
  const puedeImprimirFicha = can(session, "fichas.imprimir");
  const acciones: AccionesDeItem = {
    puedeLiberar: can(session, "preparaciones.descartar"),
    puedeReservar: can(session, "preparaciones.confirmar"),
    // "Registrar pérdida"'s co-firma: only when an ítem holds a reserva.
    dts: can(session, "preparaciones.confirmar") && receta.items.some((item) => (item.preparacion?.reservas.length ?? 0) > 0) ? await listDtParaPerdida() : [],
    usuarioId: session.usuario.id,
  };

  const estados = receta.items.map((item) => estadoItemToma(item.preparacion));
  // The pesada en la ficha (lots, real weighing, its draft): every Pendiente ítem with a vigente ficha the session may reserve.
  const pesajes = await Promise.all(
    receta.items.map((item, i) =>
      acciones.puedeReservar && estados[i] === "PENDIENTE" && item.ficha && !item.fichaDesactualizada ? getConfirmacionDeFicha(item.ficha.id) : Promise.resolve(null),
    ),
  );
  const confirmados = estados.filter((estado) => estado === "CONFIRMADA").length;
  const puedeImprimirEtiquetas = can(session, "etiquetas.imprimir");
  // The "Seleccionar etiquetas" dialog's sizes and sheet: read only when an ítem may need them.
  const [tamanos, hoja, fondoConfig] =
    puedeImprimirEtiquetas && receta.items.some((item) => item.preparacion !== null)
      ? await Promise.all([listTamanosParaImprimir(), getHojaParaImprimir(), getFondoEtiquetaParaImprimir()])
      : [[], HOJA_PREDETERMINADA, null];
  // Its rows: the confirmed ítems with their etiqueta, in ítem order; one no longer printable is listed with its reason (R22).
  const etiquetas = receta.items.flatMap((item, i) =>
    estados[i] === "CONFIRMADA" && item.preparacion?.etiquetaGenerada
      ? [
          {
            preparacionId: item.preparacion.id,
            numero: i + 1,
            nombre: nombreDeItem(item),
            noImprimible: item.preparacion.etiquetaNoImprimible,
            impresa: item.preparacion.etiquetaImpresa,
            colorFondo: colorFondoEtiqueta(item.formaFarmaceutica, fondoConfig),
          },
        ]
      : [],
  );
  const puedeConfirmarEtiquetas = can(session, "preparaciones.confirmar") && can(session, "etiquetas.generar");
  // Where the "Incluir excipientes en la etiqueta" switch starts: read only while there is something to confirm.
  const incluirExcipientes = puedeConfirmarEtiquetas && confirmados < receta.items.length ? await getIncluirExcipientesParaGenerar() : false;
  const paciente = `${receta.pacienteNombre} ${receta.pacienteApellido}`;
  const diagnostico = [receta.diagnosticoCodigo, receta.diagnosticoDescripcion].filter(Boolean).join(" - ");

  const fichas = (
    <section aria-labelledby="fichas-heading">
      <div className="section-heading">
        <h2 id="fichas-heading" className="flex items-center gap-2">
          Ítems <span className="tab-count">{receta.items.length}</span>
        </h2>
        <span className="text-xs text-zinc-500">Mientras un ítem tenga stock reservado o esté confirmado, la receta no se puede editar.</span>
      </div>
      <div className="flex flex-col gap-4">
        {receta.items.map((item, idx) => (
          <ItemToma
            key={item.id}
            item={item}
            numero={idx + 1}
            recetaId={receta.id}
            zonaHoraria={receta.zonaHoraria}
            datosOcultables={edicion !== null}
            puedeGenerarFicha={puedeGenerarFicha}
            puedeImprimirFicha={puedeImprimirFicha}
            acciones={acciones}
            pesaje={pesajes[idx] ?? null}
          />
        ))}
        {edicion ? <FichasDeItemsNuevos /> : null}
        {/* Always rendered last (null when there is nothing to do): it keeps its "just confirmed" state across the refresh. */}
        <EtiquetasDeReceta
          recetaId={receta.id}
          porConfirmar={receta.items.length - confirmados}
          todasReservadas={itemsSinReserva(estados).length === 0}
          sinAlcance={receta.items.flatMap((item, i) => (estados[i] === "RESERVADA" && item.preparacion && !item.preparacion.reservaAlcanza ? [i + 1] : []))}
          puedeConfirmar={puedeConfirmarEtiquetas}
          puedeImprimir={puedeImprimirEtiquetas}
          tamanos={tamanos}
          hoja={hoja}
          etiquetas={etiquetas}
          aConfirmar={receta.items.flatMap((item, i) =>
            estados[i] === "RESERVADA" && item.preparacion
              ? [
                  {
                    preparacionId: item.preparacion.id,
                    numero: i + 1,
                    nombre: nombreDeItem(item),
                    colorFondo: colorFondoEtiqueta(item.formaFarmaceutica, fondoConfig),
                  },
                ]
              : [],
          )}
          mesesVencimiento={receta.mesesVencimientoPreparado}
          abrirAlMontar={abrirImprimir}
          incluirExcipientesPredeterminado={incluirExcipientes}
        />
      </div>
    </section>
  );

  return (
    <div className="page">
      <PageHeader
        breadcrumbs={[{ label: "Inicio", href: "/" }, { label: "Preparaciones", href: HREF_EN_CURSO }, { label: `Receta Nº ${receta.numeroInterno}` }]}
        title={
          <span className="flex flex-wrap items-center gap-3">
            Receta Nº <span className="font-mono">{receta.numeroInterno}</span>
            <StatusBadge estado={receta.estado} />
          </span>
        }
        description={
          <>
            Tomada por <strong className="font-medium text-zinc-900">{receta.tomadaPorNombre}</strong>
            {receta.tomadaEn ? <> el {formatFechaHora(receta.tomadaEn, receta.zonaHoraria)}</> : null}
          </>
        }
        actions={
          <>
            <Link href="/preparaciones" className="btn btn-secondary">
              <ArrowLeft className="size-4" aria-hidden />
              Volver a pendientes
            </Link>
            {/* Only while no ítem has a preparación: a reserved one must be released first, a confirmed one is already in the libro. */}
            {estados.every((estado) => estado === "PENDIENTE") ? <CancelarTomaForm recetaId={receta.id} /> : null}
          </>
        }
      />

      <AvisosGeneracion exito={guardada ? "Receta actualizada." : undefined} avisos={avisos} />

      <section aria-label="Resumen de la toma" className="@container panel mb-8">
        <div className="grid gap-5 p-4 sm:p-5 @xl:grid-cols-2 @4xl:grid-cols-3">
          <div className="person-block">
            <Avatar name={paciente} />
            <div className="min-w-0">
              <p className="text-xs text-zinc-500">Paciente</p>
              <p className="truncate font-medium text-zinc-900">{paciente}</p>
              {receta.domicilioPaciente ? <p className="break-words text-xs text-zinc-500">Domicilio: {receta.domicilioPaciente}</p> : null}
            </div>
          </div>
          <div className="person-block">
            <span className="tone-tile" aria-hidden>
              <Stethoscope />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-zinc-500">Médico</p>
              <p className="truncate font-medium text-zinc-900">
                {receta.medicoApellido}, {receta.medicoNombre}
              </p>
              <p className="text-xs text-zinc-500">
                Matrícula <span className="font-mono">{receta.medicoMatricula}</span>
              </p>
            </div>
          </div>
          <div className="flex flex-col justify-center gap-2">
            <p className="text-xs text-zinc-500">Avance</p>
            {receta.items.length <= 12 ? (
              <span className="steps" aria-hidden>
                {estados.map((estado, i) => (
                  <span key={i} data-done={estado === "CONFIRMADA" || undefined} />
                ))}
              </span>
            ) : null}
            <p className="text-sm font-medium text-zinc-900">{etiquetaProgreso(confirmados, receta.items.length)}</p>
          </div>
        </div>
        <dl className="grid gap-x-8 gap-y-4 border-t border-zinc-100 px-4 py-4 text-sm sm:grid-cols-3 sm:px-5">
          <div>
            <dt className="text-xs text-zinc-500">Origen</dt>
            <dd className="text-zinc-900">{etiquetaDe(ORIGEN_RECETA_LABELS, receta.origen)}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Prescripción</dt>
            <dd className="text-zinc-900 tabular-nums">{formatFecha(receta.fechaPrescripcion)}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Ingreso</dt>
            <dd className="text-zinc-900 tabular-nums">{formatFecha(receta.fechaIngreso, receta.zonaHoraria)}</dd>
          </div>
          {diagnostico ? (
            <div className="sm:col-span-3">
              <dt className="text-xs text-zinc-500">Diagnóstico</dt>
              <dd className="text-zinc-900">{diagnostico}</dd>
            </div>
          ) : null}
        </dl>
      </section>

      {edicion ? (
        <BorradorRecetaProvider>
          <div className="mb-10">
            <EdicionRecetaDesplegable>
              <RecetaFormToma key={edicion.version} recetaId={receta.id} unidades={edicion.unidades} inicial={edicion.inicial} volverA={hrefToma(receta.id)} />
            </EdicionRecetaDesplegable>
          </div>
          {fichas}
        </BorradorRecetaProvider>
      ) : (
        fichas
      )}
      <Toaster />
    </div>
  );
}

/** What the embedded edit form needs; `version` remounts it whenever the saved receta changes (the form keeps its own state). */
async function datosEdicion(recetaId: string) {
  const [detalle, unidades] = await Promise.all([getReceta(recetaId), listUnidadesParaReceta()]);
  if (!detalle) return null;
  const inicial = inicialDesdeReceta(detalle);
  return { inicial, unidades, version: createHash("sha256").update(JSON.stringify(inicial)).digest("hex") };
}
