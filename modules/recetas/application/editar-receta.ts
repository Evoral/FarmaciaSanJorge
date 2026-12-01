/**
 * Editable while PENDIENTE_PREPARACION and no ficha has an INICIADA/CONFIRMADA preparación
 * (DESCARTADA ones, e.g. released stock reserves, do not block: openspec/specs/reserva-stock-preparacion/spec.md).
 * Removing an item with a ficha/cotización is refused because they are insert-only (openspec/specs/presupuesto-receta/spec.md).
 */
import { z } from "zod";
import { defineCommand, TipoAccion } from "@/shared/usecase";
import { ConflictError, DomainError, NotFoundError, ValidationError } from "@/shared/errors";
import { fechaIso, uuid } from "@/shared/validation";
import {
  ORIGENES_RECETA,
  esEstadoEditable,
  esFechaPrescripcionValida,
  esFechaPrescripcionVigente,
  esFechaValidaDesdeVigente,
  resumirItemsReceta,
  conUnidadBaseEnPorcentajes,
  unidadDeComponente,
  validarComponentesUi,
  validarConcentracionesReceta,
  validarCorduraConcentraciones,
  validarItemsReceta,
  validarOrigenCargaManual,
} from "../domain/receta";
import type { ComponenteInput, ItemInput } from "../domain/receta";
import {
  clasificarDrogasDeReceta,
  getMedicoRefParaReceta,
  getMagnitudesDeUnidades,
  getUnidadesParaCordura,
  getNombresParaResumen,
  getPacienteRefParaReceta,
  jornadaActualTenant,
  unidadesInvalidas,
} from "../infrastructure/referencias-repository";
import { listSinonimosGuardadosDeReceta } from "../infrastructure/formulario-queries";
import {
  existeFichaConPreparacionParaReceta,
  itemsConFichaOCotizacion,
  getRecetaParaAccion,
  listItemIds,
  lockRecetaParaAccion,
  reemplazarItemsReceta,
  updateRecetaHeader,
} from "../infrastructure/receta-repository";
import { crearRecetaInput, itemInput as itemInputAlta } from "./crear-receta";
import { aplicarCambioPago } from "./marcar-pago-receta";
import { validarSinonimosDeComponentes } from "./sinonimos-componentes";

const itemInput = itemInputAlta.extend({ id: uuid.optional() });

/**
 * `version` carries raw stored values (no transforms) for compare-and-swap.
 * `pagada` omitted leaves payment unchanged; sent applies `aplicarCambioPago` (openspec/specs/pago-receta/spec.md).
 */
const editarRecetaInput = crearRecetaInput.omit({ pagada: true, envioId: true }).extend({
  id: uuid,
  pagada: z.boolean().optional(),
  items: z.array(itemInput).min(1, "La receta debe tener al menos un ítem."),
  version: z.object({
    pacienteId: uuid,
    medicoId: uuid,
    fechaPrescripcion: fechaIso,
    fechaValidaDesde: fechaIso.nullable().default(null),
    origen: z.enum(ORIGENES_RECETA),
    diagnosticoCodigo: z.string().nullable().default(null),
    diagnosticoDescripcion: z.string().nullable().default(null),
    domicilioPaciente: z.string().nullable().default(null),
    domicilioEntrega: z.string().nullable().default(null),
  }),
  /** Item ids the client started editing from, for concurrent add/remove detection. */
  itemsVersion: z.array(uuid),
});

export type EditarRecetaInput = z.infer<typeof editarRecetaInput>;
export type EditarRecetaWireInput = z.input<typeof editarRecetaInput>;

export const CONCURRENCY_MESSAGE = "La receta fue modificada por otra persona, recargá.";

function toItemsInput(items: EditarRecetaInput["items"]): ItemInput[] {
  return items.map((item) => ({
    descripcion: item.descripcion,
    formaFarmaceutica: item.formaFarmaceutica,
    cantidadUnidades: item.cantidadUnidades,
    fraccionDosisPorUnidad: item.fraccionDosisPorUnidad,
    cantidadTotal: item.cantidadTotal,
    unidadTotalId: item.unidadTotalId ?? null,
    observaciones: item.observaciones,
    posologia: item.posologia,
    duracionTratamientoDias: item.duracionTratamientoDias,
    componentes: item.componentes.map(
      (c): ComponenteInput => ({
        drogaId: c.drogaId,
        cantidad: c.cantidad,
        unidadMedidaId: c.unidadMedidaId,
        modoExpresion: c.modoExpresion,
        unidadReferenciaId: c.unidadReferenciaId ?? null,
        drogaAliasId: c.drogaAliasId ?? null,
      }),
    ),
  }));
}

function mismoConjunto(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((x) => setB.has(x));
}

export const editarRecetaCommand = defineCommand({
  name: "recetas.editar",
  permiso: "recetas.editar",
  input: editarRecetaInput,
  audit: { entidad: "receta", accion: TipoAccion.MODIFICAR },
  handler: async ({ tx, session, input }) => {
    const locked = await lockRecetaParaAccion(tx, session.tenantId, input.id);
    if (!locked) throw new NotFoundError("Receta no encontrada.");

    const actual = await getRecetaParaAccion(tx, session.tenantId, input.id);
    if (!actual) throw new NotFoundError("Receta no encontrada.");

    if (!esEstadoEditable(actual.estado)) {
      throw new DomainError(`La receta no se puede editar en su estado actual (${actual.estado}). Solo es editable mientras está pendiente de preparación.`);
    }
    if (await existeFichaConPreparacionParaReceta(tx, session.tenantId, input.id)) {
      throw new DomainError("La receta no se puede editar: tiene una preparación en curso o confirmada (si es una reserva de stock, liberala primero).");
    }

    const actualFechaISO = actual.fechaPrescripcion.toISOString().slice(0, 10);
    const actualValidaDesdeISO = actual.fechaValidaDesde ? actual.fechaValidaDesde.toISOString().slice(0, 10) : null;
    const versionMatches =
      actual.pacienteId === input.version.pacienteId &&
      actual.medicoId === input.version.medicoId &&
      actualFechaISO === input.version.fechaPrescripcion &&
      actualValidaDesdeISO === input.version.fechaValidaDesde &&
      actual.origen === input.version.origen &&
      actual.diagnosticoCodigo === input.version.diagnosticoCodigo &&
      actual.diagnosticoDescripcion === input.version.diagnosticoDescripcion &&
      actual.domicilioPaciente === input.version.domicilioPaciente &&
      (actual.domicilioEntrega ?? null) === input.version.domicilioEntrega;
    if (!versionMatches) {
      throw new ConflictError(CONCURRENCY_MESSAGE);
    }

    const idsActuales = await listItemIds(tx, session.tenantId, input.id);
    if (!mismoConjunto(idsActuales, input.itemsVersion)) {
      throw new ConflictError(CONCURRENCY_MESSAGE);
    }

    // "Ítem N" = position in the receta as its detail page lists it (same unordered-by-column read as getRecetaConItems).
    const idsEnviados = new Set(input.items.flatMap((item) => (item.id ? [item.id] : [])));
    const aQuitar = idsActuales.filter((id) => !idsEnviados.has(id));
    if (aQuitar.length > 0) {
      const conFicha = await itemsConFichaOCotizacion(tx, session.tenantId, aQuitar);
      const primero = idsActuales.findIndex((id) => conFicha.has(id));
      if (primero >= 0) {
        throw new ValidationError(
          `No se puede quitar el ítem ${primero + 1} porque ya tiene ficha técnica. Si la receta se cargó mal, anulala y cargala de nuevo.`,
        );
      }
    }

    validarOrigenCargaManual(input.origen, actual.origen);

    // The alta's validity checks (crear-receta.ts), only when the validity changes: an unchanged one may have
    // expired since the alta and must not block fixing an ítem of a receta still pending preparación.
    if (input.fechaPrescripcion !== actualFechaISO || input.fechaValidaDesde !== actualValidaDesdeISO) {
      const jornadaActual = await jornadaActualTenant(tx, session.tenantId);
      if (!esFechaPrescripcionValida(input.fechaPrescripcion, jornadaActual)) {
        throw new ValidationError("La fecha de prescripción no puede ser futura.");
      }
      if (input.fechaValidaDesde !== null && input.fechaValidaDesde < input.fechaPrescripcion) {
        throw new ValidationError("La fecha de validez no puede ser anterior a la fecha de prescripción.");
      }
      if (input.fechaValidaDesde !== null) {
        if (!esFechaValidaDesdeVigente(input.fechaValidaDesde, jornadaActual)) {
          throw new ValidationError("La fecha de validez no puede tener más de un mes ni ser de un mes próximo.");
        }
      } else if (!esFechaPrescripcionVigente(input.fechaPrescripcion, jornadaActual)) {
        throw new ValidationError("La receta está vencida: tiene más de un mes desde su prescripción.");
      }
    }

    const paciente = await getPacienteRefParaReceta(tx, session.tenantId, input.pacienteId);
    if (!paciente) throw new NotFoundError("Paciente no encontrado.");
    if (paciente.fechaBaja !== null) throw new DomainError("El paciente está dado de baja.");

    const medico = await getMedicoRefParaReceta(tx, session.tenantId, input.medicoId);
    if (!medico) throw new NotFoundError("Médico no encontrado.");
    if (medico.fechaBaja !== null) throw new DomainError("El médico está dado de baja.");

    let itemsDominio = toItemsInput(input.items);
    validarItemsReceta(itemsDominio);

    const drogaIds = itemsDominio.flatMap((item) => item.componentes.map((c) => c.drogaId));
    const drogas = await clasificarDrogasDeReceta(tx, session.tenantId, drogaIds);
    itemsDominio = conUnidadBaseEnPorcentajes(itemsDominio, drogas.unidadesBase);
    if (drogas.invalidas.length > 0) {
      throw new ValidationError("Una o más drogas seleccionadas no existen o están dadas de baja.");
    }
    if (drogas.materiales.length > 0) {
      throw new ValidationError(`Los materiales no se cargan como componentes de la receta: ${drogas.materiales.join(", ")}.`);
    }
    // A synonym removed since the receta was loaded may stay on the componentes that already had it (read before the replace).
    const sinonimos = await validarSinonimosDeComponentes(tx, session.tenantId, itemsDominio.flatMap((item) => item.componentes), () =>
      listSinonimosGuardadosDeReceta(tx, session.tenantId, input.id),
    );
    const unidadIds = [
      ...itemsDominio.flatMap((item) => item.componentes.flatMap((c) => (c.unidadReferenciaId ? [c.unidadMedidaId, c.unidadReferenciaId] : [c.unidadMedidaId]))),
      ...itemsDominio.flatMap((item) => (item.unidadTotalId ? [item.unidadTotalId] : [])),
    ];
    if ((await unidadesInvalidas(tx, unidadIds)).length > 0) {
      throw new ValidationError("Una o más unidades de medida seleccionadas no existen o están dadas de baja.");
    }
    const magnitudes = await getMagnitudesDeUnidades(tx, unidadIds);
    validarConcentracionesReceta(itemsDominio, magnitudes);
    validarComponentesUi(itemsDominio, magnitudes, drogas.drogasUi);
    validarCorduraConcentraciones(itemsDominio, await getUnidadesParaCordura(tx, unidadIds));

    const headerUpdated = await updateRecetaHeader(
      tx,
      session.tenantId,
      {
        id: input.id,
        pacienteId: input.pacienteId,
        medicoId: input.medicoId,
        fechaPrescripcion: input.fechaPrescripcion,
        fechaValidaDesde: input.fechaValidaDesde,
        origen: input.origen,
        diagnosticoCodigo: input.diagnosticoCodigo,
        diagnosticoDescripcion: input.diagnosticoDescripcion,
        domicilioPaciente: input.domicilioPaciente,
        domicilioEntrega: input.domicilioEntrega,
      },
      input.version,
    );
    if (!headerUpdated) throw new ConflictError(CONCURRENCY_MESSAGE);

    // Its own audit row (pagada before/after), like the detail's switch; nothing when the flag does not change.
    if (input.pagada !== undefined) await aplicarCambioPago({ tx, session }, input.id, input.pagada);

    await reemplazarItemsReceta(
      tx,
      session.tenantId,
      input.id,
      input.items.map((item) => ({
        id: item.id,
        descripcion: item.descripcion,
        formaFarmaceutica: item.formaFarmaceutica,
        cantidadUnidades: item.cantidadUnidades,
        fraccionDosisPorUnidad: item.fraccionDosisPorUnidad,
        cantidadTotal: item.cantidadTotal,
        unidadTotalId: item.unidadTotalId ?? null,
        observaciones: item.observaciones,
        posologia: item.posologia,
        duracionTratamientoDias: item.duracionTratamientoDias,
        componentes: item.componentes.map((c) => ({
          drogaId: c.drogaId,
          cantidad: c.cantidad,
          unidadMedidaId: unidadDeComponente(c, drogas.unidadesBase),
          modoExpresion: c.modoExpresion,
          unidadReferenciaId: c.unidadReferenciaId ?? null,
          esPrincipioActivo: drogas.principiosActivos.has(c.drogaId),
          drogaAliasId: c.drogaAliasId ?? null,
        })),
      })),
    );

    // Readable names for the audit row, taken NOW: later renames must not rewrite history.
    const pacienteAnterior = actual.pacienteId === paciente.id ? paciente : await getPacienteRefParaReceta(tx, session.tenantId, actual.pacienteId);
    const medicoAnterior = actual.medicoId === medico.id ? medico : await getMedicoRefParaReceta(tx, session.tenantId, actual.medicoId);
    const nombrePaciente = (p: { nombre: string; apellido: string } | null) => (p ? `${p.apellido}, ${p.nombre}` : null);
    const nombreMedico = (m: { nombre: string; apellido: string; matricula: string } | null) =>
      m ? `${m.apellido}, ${m.nombre} — matrícula ${m.matricula}` : null;
    const nombres = { ...(await getNombresParaResumen(tx, session.tenantId, drogaIds, unidadIds)), sinonimos };

    return {
      output: { id: input.id },
      audit: {
        entidadId: input.id,
        valorAnterior: {
          pacienteId: actual.pacienteId,
          paciente: nombrePaciente(pacienteAnterior),
          medicoId: actual.medicoId,
          medico: nombreMedico(medicoAnterior),
          fechaPrescripcion: actualFechaISO,
          fechaValidaDesde: actualValidaDesdeISO,
          origen: actual.origen,
          diagnosticoCodigo: actual.diagnosticoCodigo,
          diagnosticoDescripcion: actual.diagnosticoDescripcion,
          domicilioPaciente: actual.domicilioPaciente,
          domicilioEntrega: actual.domicilioEntrega,
        },
        valorNuevo: {
          pacienteId: input.pacienteId,
          paciente: nombrePaciente(paciente),
          medicoId: input.medicoId,
          medico: nombreMedico(medico),
          fechaPrescripcion: input.fechaPrescripcion,
          fechaValidaDesde: input.fechaValidaDesde,
          origen: input.origen,
          diagnosticoCodigo: input.diagnosticoCodigo,
          diagnosticoDescripcion: input.diagnosticoDescripcion,
          domicilioPaciente: input.domicilioPaciente,
          domicilioEntrega: input.domicilioEntrega,
          items: input.items,
          itemsResumen: resumirItemsReceta(itemsDominio, nombres),
        },
      },
    };
  },
});

export async function editarReceta(input: EditarRecetaWireInput): Promise<{ id: string }> {
  return editarRecetaCommand.execute(input);
}
