import Link from "next/link";
import { CircleAlert, CircleCheck, FlaskConical } from "lucide-react";
import type { DatosConfirmacion } from "@/modules/preparaciones/application/datos-confirmacion";
import type { ItemDeToma } from "@/modules/preparaciones/application/get-toma-receta";
import { ESTADO_ITEM_TOMA_LABELS, estadoItemToma } from "@/modules/preparaciones/domain/toma";
import type { EstadoItemToma } from "@/modules/preparaciones/domain/toma";
import { SoloConEdicionCerrada } from "@/modules/preparaciones/ui/borrador-receta";
import { FichaTecnicaEnToma, RequiereRecetaGuardada } from "@/modules/preparaciones/ui/fichas-borrador";
import { ContinuarPreparacionDialog } from "@/modules/preparaciones/ui/continuar-preparacion-dialog";
import { MarcarPreparadaDialog } from "@/modules/preparaciones/ui/pesaje-en-toma/marcar-preparada-dialog";
import { PesajeProvider } from "@/modules/preparaciones/ui/pesaje-en-toma/pesaje-contexto";
import { PesajeTabla } from "@/modules/preparaciones/ui/pesaje-en-toma/pesaje-tabla";
import { LiberarReservaForm, PerdidaReservaDialog, RecalcularReservaForm } from "@/modules/preparaciones/ui/reserva-acciones";
import { ItemDatos } from "@/modules/preparaciones/ui/item-datos";
import { LineasFichaTabla } from "@/modules/preparaciones/ui/lineas-ficha-tabla";
import { FichaVersionResumen } from "@/modules/elaboracion/ui/ficha-version-resumen";
import { GenerarFichaForm } from "@/modules/elaboracion/ui/generar-ficha-form";
import { ImprimirFichaLink } from "@/modules/elaboracion/ui/imprimir-ficha-link";
import { FORMA_FARMACEUTICA_LABELS, etiquetaDe } from "@/shared/labels/enum-labels";
import { formatFechaHora } from "@/shared/format/fecha";
import { nombreDeUsuario } from "@/shared/format/usuario";
import { ToneBadge, type BadgeTone } from "@/shared/ui/status-badge";

const TONO_ESTADO_ITEM: Record<EstadoItemToma, BadgeTone> = {
  PENDIENTE: "neutral",
  EN_CONFIRMACION: "warn",
  RESERVADA: "warn",
  CONFIRMADA: "success",
};

/** The ítem's name on its card and in "Seleccionar etiquetas". */
export function nombreDeItem(item: ItemDeToma): string {
  return item.descripcion ?? etiquetaDe(FORMA_FARMACEUTICA_LABELS, item.formaFarmaceutica);
}

/** What the session may do on a reserved ítem. */
export interface AccionesDeItem {
  /** `preparaciones.descartar`: "Liberar reserva". */
  puedeLiberar: boolean;
  /** `preparaciones.confirmar`: "Recalcular reserva" and "Registrar pérdida". */
  puedeReservar: boolean;
  /** DTs vigentes for "Registrar pérdida"'s co-firma. */
  dts: { usuarioId: string; nombre: string; apellido: string; esAdministrador: boolean }[];
  /** The session's usuario (is the operator a DT?). */
  usuarioId: string;
}

export function ItemToma({
  item,
  numero,
  recetaId,
  zonaHoraria,
  datosOcultables,
  puedeGenerarFicha,
  puedeImprimirFicha,
  acciones,
  pesaje,
}: {
  item: ItemDeToma;
  numero: number;
  recetaId: string;
  zonaHoraria: string;
  /** There is an edit form above: the ítem's data hide while it is open (it already shows them). */
  datosOcultables: boolean;
  puedeGenerarFicha: boolean;
  puedeImprimirFicha: boolean;
  acciones: AccionesDeItem;
  /** The pesada en la ficha's data (lots, draft): a Pendiente ítem the session may reserve; `null` otherwise. */
  pesaje: DatosConfirmacion | null;
}) {
  const estado = estadoItemToma(item.preparacion);
  const ficha = item.ficha;
  const nombre = nombreDeItem(item);
  const preparacion = item.preparacion;
  // In the actions bar, just left of the ítem's main action (Marcar como preparada, Liberar reserva, Ver preparación).
  const imprimirFicha = puedeImprimirFicha && ficha ? <ImprimirFichaLink fichaTecnicaId={ficha.id} href={`/api/preparaciones/fichas/${ficha.id}/pdf`} /> : null;

  const tarjeta = (
    <article className="group-card" aria-labelledby={`item-toma-${item.id}`}>
      <div className="group-card-header">
        <span className="index-badge" aria-hidden>
          {numero}
        </span>
        <h3 id={`item-toma-${item.id}`} className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-900">
          <span className="sr-only">Ítem {numero}: </span>
          {nombre}
        </h3>
        <ToneBadge tone={TONO_ESTADO_ITEM[estado]}>{ESTADO_ITEM_TOMA_LABELS[estado]}</ToneBadge>
      </div>

      <div className="flex flex-col gap-5 p-4 sm:p-5">
        {datosOcultables ? (
          <SoloConEdicionCerrada>
            <div className="min-w-0 border-b border-zinc-100 pb-4">
              <ItemDatos item={item} />
            </div>
          </SoloConEdicionCerrada>
        ) : (
          <div className="min-w-0 border-b border-zinc-100 pb-4">
            <ItemDatos item={item} />
          </div>
        )}

        <div className="min-w-0">
          {/* The saved ficha; replaced by the live preview while the form has unsaved changes to this ítem. */}
          <FichaTecnicaEnToma itemId={item.id}>
            <h4 className="mb-3 text-sm font-semibold text-zinc-900">Ficha técnica</h4>
            {ficha ? (
              <div className="flex min-w-0 flex-col gap-3">
                <FichaVersionResumen
                  fichaTecnicaId={ficha.id}
                  version={ficha.version}
                  cantidadLineas={ficha.lineas.length}
                  generadaEnTexto={formatFechaHora(ficha.generadaEn, zonaHoraria)}
                  generadaPorNombre={ficha.generadaPorNombre}
                  puedeImprimir={false}
                />
                {pesaje ? <PesajeTabla lineasFicha={ficha.lineas} /> : <LineasFichaTabla lineas={ficha.lineas} />}
              </div>
            ) : (
              <p className="text-sm text-zinc-500">Todavía no se generó la ficha técnica de este ítem.</p>
            )}
            {estado === "PENDIENTE" && item.fichaDesactualizada ? (
              <div role="alert" className="alert alert-warn mt-3">
                <CircleAlert aria-hidden />
                <div>
                  <p className="font-semibold">Ficha desactualizada</p>
                  <p>{item.fichaDesactualizada}</p>
                  {puedeGenerarFicha ? null : <p>Pedile a alguien con permiso para generar fichas técnicas que la genere.</p>}
                </div>
              </div>
            ) : null}
            {/* Saving the receta regenerates the fichas by itself (with `fichas.generar`): by hand when an ítem has none or it is desactualizada (R18). */}
            {puedeGenerarFicha && estado === "PENDIENTE" && (!ficha || item.fichaDesactualizada) ? (
              <RequiereRecetaGuardada nota={null}>
                <div className="mt-3">
                  <GenerarFichaForm itemRecetaId={item.id} recetaId={recetaId} label="Generar ficha técnica" />
                </div>
              </RequiereRecetaGuardada>
            ) : null}
          </FichaTecnicaEnToma>
        </div>

        {estado === "RESERVADA" && preparacion ? (
          <div className="border-t border-zinc-100 pt-4">
            <h4 className="mb-2 text-sm font-semibold text-zinc-900">Stock reservado</h4>
            {preparacion.reservaAlcanza ? null : (
              <div role="alert" className="alert alert-danger mb-3">
                <CircleAlert aria-hidden />
                <div className="flex flex-col items-start gap-2">
                  <p>La reserva ya no alcanza (cambió el stock o venció una partida): recalculala antes de imprimir las etiquetas.</p>
                  {acciones.puedeReservar && !ficha?.lineas.some((l) => l.esEnraseManual) ? <RecalcularReservaForm preparacionId={preparacion.id} /> : null}
                </div>
              </div>
            )}
            <ul className="flex flex-col gap-1 text-sm">
              {preparacion.reservas.map((reserva, i) => (
                <li key={i} className="flex flex-wrap gap-x-2">
                  <span className="font-medium text-zinc-900">{reserva.drogaNombre}</span>
                  <span className="text-zinc-500">
                    Lote <span className="font-mono text-zinc-900">{reserva.lote}</span>
                  </span>
                  <span className="font-mono tabular-nums text-zinc-900">
                    {reserva.cantidad} <span className="text-zinc-500">{reserva.unidadSimbolo}</span>
                  </span>
                  {reserva.equivalenciaManual ? <ToneBadge tone="warn">Cantidad manual (sin equivalencia U.I.)</ToneBadge> : null}
                  {reserva.avisoVencimiento ? <ToneBadge tone={reserva.vencida ? "danger" : "warn"}>{reserva.avisoVencimiento}</ToneBadge> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      {estado === "RESERVADA" && (preparacion?.excipiente || (preparacion?.insumos.length ?? 0) > 0) ? (
        // Excipiente used: chosen from the catalog in the ficha before reserving, its stock reserved
        // with the drogas; read-only here (to change it, "Liberar reserva"). Goes into the libro at "Imprimir etiquetas".
        // The material and insumos adicionales: the same, read-only.
        <div className="flex flex-col gap-1 border-t border-zinc-100 px-4 py-3 text-sm text-zinc-600 sm:px-5">
          {preparacion?.excipiente ? (
            <p>
              Excipiente utilizado: <span className="font-medium text-zinc-900">{preparacion.excipiente}</span>
            </p>
          ) : null}
          {preparacion?.insumos
            .filter((i) => i.tipo === "MATERIAL")
            .map((i) => (
              <p key={i.texto}>
                Material utilizado: <span className="font-medium text-zinc-900">{i.texto}</span>
              </p>
            ))}
          {preparacion && preparacion.insumos.some((i) => i.tipo === "ADICIONAL") ? (
            <p>
              Insumos adicionales:{" "}
              <span className="font-medium text-zinc-900">
                {preparacion.insumos
                  .filter((i) => i.tipo === "ADICIONAL")
                  .map((i) => i.texto)
                  .join("; ")}
              </span>
            </p>
          ) : null}
        </div>
      ) : null}

      {/*
        Footer: the ítem's note on the left; on the right, one block whose width is the widest of its rows -- the
        reserved ítem's alternative flows (small) on top, the main flow below as EQUAL-width buttons filling the block.
        The etiquetas are printed for the whole receta, below the last ítem (EtiquetasDeReceta).
      */}
      <div className="flex flex-wrap items-end justify-end gap-3 border-t border-zinc-100 bg-zinc-50/60 px-4 py-3 sm:px-5">
        <div className="mr-auto min-w-0 basis-60 self-center text-sm text-zinc-600">
          {estado === "CONFIRMADA" && preparacion ? (
            <span className="flex items-center gap-1.5 font-medium text-emerald-700">
              <CircleCheck className="size-4" aria-hidden />
              Confirmada
            </span>
          ) : estado === "PENDIENTE" ? (
            // Reserving locks the receta: never with unsaved edits in the form above (nor printing a ficha the edits will replace).
            <RequiereRecetaGuardada>
              {ficha ? null : (
                <p>{puedeGenerarFicha ? "Generá la ficha técnica para poder reservar el stock." : "Falta generar la ficha técnica de este ítem para poder reservar el stock."}</p>
              )}
            </RequiereRecetaGuardada>
          ) : null}
        </div>
        <div className="flex w-full max-w-full flex-col gap-2 sm:w-auto">
          {estado === "RESERVADA" && preparacion && (acciones.puedeReservar || acciones.puedeLiberar) ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {acciones.puedeReservar ? <ContinuarPreparacionDialog objetivo={{ reservaDePreparacionId: preparacion.id }} itemNombre={`Ítem ${numero}: ${nombre}`} /> : null}
              {acciones.puedeLiberar ? <LiberarReservaForm preparacionId={preparacion.id} /> : null}
              {acciones.puedeReservar ? (
                <PerdidaReservaDialog
                  preparacionId={preparacion.id}
                  partidas={preparacion.reservas}
                  dts={acciones.dts.map((dt) => ({ id: dt.usuarioId, label: nombreDeUsuario(dt) }))}
                  operadorEsDt={acciones.dts.some((dt) => dt.usuarioId === acciones.usuarioId)}
                  itemNombre={`Ítem ${numero}: ${nombre}`}
                />
              ) : null}
            </div>
          ) : null}
          {/* Full-width stacked on phones; one equal column per button from sm+. */}
          <div className="grid grid-cols-1 gap-2 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none [&>.btn]:w-full">
            {estado === "CONFIRMADA" && preparacion ? (
              <>
                {imprimirFicha}
                <Link href={`/preparaciones/${preparacion.id}`} className="btn btn-secondary">
                  Ver preparación
                </Link>
              </>
            ) : estado === "RESERVADA" && preparacion ? (
              imprimirFicha
            ) : estado === "EN_CONFIRMACION" && preparacion ? (
              // A preparación INICIADA without reserva (the former flows, or the ficha técnica screen's former "Preparar"): confirmed or discarded on its own screen.
              <>
                {imprimirFicha}
                <Link href={`/preparaciones/${preparacion.id}`} className="btn btn-primary">
                  <FlaskConical className="size-4" aria-hidden />
                  Continuar
                </Link>
              </>
            ) : ficha && !item.fichaDesactualizada ? (
              <RequiereRecetaGuardada nota={null}>
                {imprimirFicha}
                {pesaje ? (
                  <MarcarPreparadaDialog itemNombre={`Ítem ${numero}: ${nombre}`} />
                ) : (
                  <ContinuarPreparacionDialog objetivo={{ fichaTecnicaId: ficha.id }} itemNombre={`Ítem ${numero}: ${nombre}`} />
                )}
              </RequiereRecetaGuardada>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
  // Keyed by ficha: after an edit generates a new version, the workspace restarts from its (carried-over) drafts
  // instead of keeping the previous version's línea ids, which no longer save.
  return pesaje ? (
    <PesajeProvider key={pesaje.fichaTecnicaId} datos={pesaje}>
      {tarjeta}
    </PesajeProvider>
  ) : (
    tarjeta
  );
}
