import { Prisma, type TipoMagnitud } from "@/generated/prisma/client";
import type { EstadoReceta, FormaFarmaceutica, ModoExpresion, OrigenReceta, UnidadParaCordura } from "../domain/receta";
import type { FiltroPagoReceta } from "../domain/pago";
import { MODO_LECTOR_QR_POR_DEFECTO, parseModoLectorQr, type ModoLectorQr } from "../domain/modo-lector-qr";
import { ordenarComponentes } from "@/modules/elaboracion/domain/orden-componentes";
import { rangoDeJornadas } from "@/shared/time/jornada";
import { busquedaDrogaLike, patron } from "@/shared/db/busqueda-droga";
import { buscarPersonasPorNombre } from "@/shared/db/busqueda-persona";
import { simboloParaMostrar } from "@/modules/elaboracion/domain/concentracion";

export async function jornadaActualTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ jornada: string }[]>`
    SELECT fsj.jornada_actual(${tenantId}::uuid)::text AS jornada
  `;
  if (!rows[0]) throw new Error(`jornadaActualTenant: no row for tenant ${tenantId}`);
  return rows[0].jornada;
}

export interface PacienteRef {
  id: string;
  nombre: string;
  apellido: string;
  fechaBaja: Date | null;
}

export async function getPacienteRefParaReceta(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<PacienteRef | null> {
  return tx.paciente.findUnique({ where: { id, tenantId }, select: { id: true, nombre: true, apellido: true, fechaBaja: true } });
}

export interface MedicoRef {
  id: string;
  nombre: string;
  apellido: string;
  matricula: string;
  fechaBaja: Date | null;
}

export async function getMedicoRefParaReceta(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<MedicoRef | null> {
  return tx.medico.findUnique({
    where: { id, tenantId },
    select: { id: true, nombre: true, apellido: true, matricula: true, fechaBaja: true },
  });
}

export interface DrogasDeReceta {
  invalidas: string[];
  /** Vigente ids with clase DROGA (server sets `es_principio_activo`, never the client). */
  principiosActivos: ReadonlySet<string>;
  /** Names of vigente MATERIAL rows (never prescribed). */
  materiales: string[];
  /** `%` concentrations are stored in each droga's base unit. */
  unidadesBase: ReadonlyMap<string, string>;
  drogasUi: ReadonlyMap<string, { nombre: string; seDosificaEnUi: boolean }>;
}

export async function clasificarDrogasDeReceta(tx: Prisma.TransactionClient, tenantId: string, drogaIds: string[]): Promise<DrogasDeReceta> {
  if (drogaIds.length === 0) return { invalidas: [], principiosActivos: new Set(), materiales: [], unidadesBase: new Map(), drogasUi: new Map() };
  const unicos = Array.from(new Set(drogaIds));
  const vigentes = await tx.droga.findMany({
    where: { tenantId, id: { in: unicos }, fechaBaja: null },
    select: { id: true, nombre: true, clase: true, unidadBaseId: true, seDosificaEnUi: true },
  });
  const vigentesSet = new Set(vigentes.map((d) => d.id));
  return {
    invalidas: unicos.filter((id) => !vigentesSet.has(id)),
    principiosActivos: new Set(vigentes.filter((d) => d.clase === "DROGA").map((d) => d.id)),
    materiales: vigentes.filter((d) => d.clase === "MATERIAL").map((d) => d.nombre),
    unidadesBase: new Map(vigentes.map((d) => [d.id, d.unidadBaseId])),
    drogasUi: new Map(vigentes.map((d) => [d.id, { nombre: d.nombre, seDosificaEnUi: d.seDosificaEnUi }])),
  };
}

export async function unidadesInvalidas(tx: Prisma.TransactionClient, unidadIds: string[]): Promise<string[]> {
  if (unidadIds.length === 0) return [];
  const unicos = Array.from(new Set(unidadIds));
  const vigentes = await tx.unidadMedida.findMany({ where: { id: { in: unicos }, fechaBaja: null }, select: { id: true } });
  const vigentesSet = new Set(vigentes.map((u) => u.id));
  return unicos.filter((id) => !vigentesSet.has(id));
}

export async function getMagnitudesDeUnidades(tx: Prisma.TransactionClient, unidadIds: string[]): Promise<Map<string, string>> {
  if (unidadIds.length === 0) return new Map();
  const unidades = await tx.unidadMedida.findMany({ where: { id: { in: [...new Set(unidadIds)] } }, select: { id: true, tipoMagnitud: true } });
  return new Map(unidades.map((u) => [u.id, u.tipoMagnitud]));
}

export async function getUnidadesParaCordura(tx: Prisma.TransactionClient, unidadIds: string[]): Promise<Map<string, UnidadParaCordura>> {
  if (unidadIds.length === 0) return new Map();
  const unidades = await tx.unidadMedida.findMany({
    where: { id: { in: [...new Set(unidadIds)] } },
    select: { id: true, tipoMagnitud: true, factorABase: true, simbolo: true },
  });
  return new Map(unidades.map((u) => [u.id, { tipoMagnitud: u.tipoMagnitud, factorABase: u.factorABase.toString(), simbolo: u.simbolo }]));
}

/** Includes drogas/unidades given de baja so historical audit summaries still resolve. */
export async function getNombresParaResumen(
  tx: Prisma.TransactionClient,
  tenantId: string,
  drogaIds: string[],
  unidadIds: string[],
): Promise<{ drogas: Map<string, string>; unidades: Map<string, string> }> {
  const drogas = drogaIds.length === 0 ? [] : await tx.droga.findMany({ where: { tenantId, id: { in: [...new Set(drogaIds)] } }, select: { id: true, nombre: true } });
  const unidades = unidadIds.length === 0 ? [] : await tx.unidadMedida.findMany({ where: { id: { in: [...new Set(unidadIds)] } }, select: { id: true, simbolo: true } });
  return { drogas: new Map(drogas.map((d) => [d.id, d.nombre])), unidades: new Map(unidades.map((u) => [u.id, u.simbolo])) };
}

export interface DrogaOpcion {
  id: string;
  nombre: string;
  unidadBaseId: string;
  unidadBaseSimbolo: string;
  seDosificaEnUi: boolean;
  sinonimo: string | null;
  sinonimoId: string | null;
}

/** Returns both droga names and vigente synonyms as separate options (openspec/specs/sinonimos-droga/spec.md R9); excludes MATERIAL. */
export async function listDrogasParaReceta(
  tx: Prisma.TransactionClient,
  tenantId: string,
  search?: string,
  limit = 20,
): Promise<DrogaOpcion[]> {
  const like = busquedaDrogaLike(search);
  const texto = (search ?? "").trim().slice(0, 100);
  const rows = await tx.$queryRaw<{ id: string; nombre: string; unidad_base_id: string; simbolo: string; se_dosifica_en_ui: boolean; sinonimo: string | null; sinonimo_id: string | null }[]>`
    SELECT id, nombre, unidad_base_id, simbolo, se_dosifica_en_ui, sinonimo, sinonimo_id FROM (
      SELECT d.id, d.nombre::text AS nombre, d.unidad_base_id, u.simbolo, d.se_dosifica_en_ui, NULL::text AS sinonimo, NULL::text AS sinonimo_id,
        fsj.normalizar_nombre(d.nombre) = fsj.normalizar_nombre(${texto}::text) AS exacto
      FROM fsj.droga d
      JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
      WHERE d.tenant_id = ${tenantId}::uuid
        AND d.fecha_baja IS NULL
        AND d.clase <> 'MATERIAL'
        AND ${like === null ? Prisma.sql`TRUE` : Prisma.sql`fsj.normalizar_nombre(d.nombre) LIKE ${patron(like)}`}
      UNION ALL
      SELECT d.id, d.nombre::text, d.unidad_base_id, u.simbolo, d.se_dosifica_en_ui, da.texto::text, da.id::text,
        fsj.normalizar_nombre(da.alias_normalizado) = fsj.normalizar_nombre(${texto}::text)
      FROM fsj.droga_alias da
      JOIN fsj.droga d ON d.id = da.droga_id AND d.tenant_id = da.tenant_id
      JOIN fsj.unidad_medida u ON u.id = d.unidad_base_id
      WHERE da.tenant_id = ${tenantId}::uuid
        AND da.fecha_baja IS NULL
        AND d.fecha_baja IS NULL
        AND d.clase <> 'MATERIAL'
        AND ${like === null ? Prisma.sql`FALSE` : Prisma.sql`fsj.normalizar_nombre(da.alias_normalizado) LIKE ${patron(like)}`}
    ) t
    ORDER BY t.exacto DESC, (t.sinonimo IS NOT NULL), t.nombre, t.sinonimo, t.id
    LIMIT ${limit}::int
  `;
  return rows.map((r) => ({ id: r.id, nombre: r.nombre, unidadBaseId: r.unidad_base_id, unidadBaseSimbolo: r.simbolo, seDosificaEnUi: r.se_dosifica_en_ui, sinonimo: r.sinonimo, sinonimoId: r.sinonimo_id }));
}

export interface SinonimoDeComponente {
  id: string;
  drogaId: string;
  texto: string;
  vigente: boolean;
}

export async function getSinonimosParaComponentes(tx: Prisma.TransactionClient, tenantId: string, ids: string[]): Promise<Map<string, SinonimoDeComponente>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.drogaAlias.findMany({
    where: { tenantId, id: { in: [...new Set(ids)] } },
    select: { id: true, drogaId: true, texto: true, fechaBaja: true, droga: { select: { fechaBaja: true } } },
  });
  return new Map(rows.map((r) => [r.id, { id: r.id, drogaId: r.drogaId, texto: r.texto, vigente: r.fechaBaja === null && r.droga.fechaBaja === null }]));
}

/** Returns "drogaId|drogaAliasId" pairs already saved so an edit can keep a deactivated synonym. */
export async function listSinonimosGuardadosDeReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<Set<string>> {
  const rows = await tx.componenteItemReceta.findMany({
    where: { tenantId, itemReceta: { recetaId }, drogaAliasId: { not: null } },
    select: { drogaId: true, drogaAliasId: true },
  });
  return new Set(rows.map((r) => `${r.drogaId}|${r.drogaAliasId}`));
}

export interface UnidadOpcion {
  id: string;
  nombre: string;
  simbolo: string;
  tipoMagnitud: string;
}

/** Catalog units never prescribed in a receta; hidden from the picker only (still valid elsewhere, e.g. the cost comparator). */
const UNIDADES_OCULTAS_EN_RECETA = ["MICROLITRO"];

export async function listUnidadesParaReceta(tx: Prisma.TransactionClient): Promise<UnidadOpcion[]> {
  const rows = await tx.unidadMedida.findMany({
    where: { fechaBaja: null, codigo: { notIn: UNIDADES_OCULTAS_EN_RECETA } },
    orderBy: [{ tipoMagnitud: "asc" }, { factorABase: "asc" }, { nombre: "asc" }],
    select: { id: true, nombre: true, simbolo: true, tipoMagnitud: true },
  });
  return rows;
}

/** Reads `lector_qr_receta` directly (module boundary); falls back to CAMARA on missing/unknown value (openspec/specs/importacion-receta-qr/spec.md). */
export async function getModoLectorQrFarmacia(tx: Prisma.TransactionClient, tenantId: string): Promise<ModoLectorQr> {
  const row = await tx.parametro.findUnique({
    where: { tenantId_clave: { tenantId, clave: "lector_qr_receta" } },
    select: { valor: true },
  });
  return parseModoLectorQr(row?.valor) ?? MODO_LECTOR_QR_POR_DEFECTO;
}

export interface NuevoComponenteInput {
  drogaId: string;
  cantidad: string | null;
  unidadMedidaId: string;
  modoExpresion: ModoExpresion;
  unidadReferenciaId?: string | null;
  esPrincipioActivo: boolean;
  drogaAliasId?: string | null;
}

export interface NuevoItemInput {
  descripcion: string | null;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: number;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string | null;
  unidadTotalId: string | null;
  observaciones: string | null;
  posologia: string | null;
  duracionTratamientoDias: number | null;
  componentes: NuevoComponenteInput[];
}

export interface NuevaRecetaInput {
  tenantId: string;
  pacienteId: string;
  medicoId: string;
  fechaPrescripcion: string;
  origen: OrigenReceta;
  registradaPorId: string;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  domicilioPaciente: string | null;
  domicilioEntrega: string | null;
  pagada?: boolean;
  emisor?: string | null;
  nroRecetaEmisor?: string | null;
  urlVerificacion?: string | null;
  fechaValidaDesde?: string | null;
  envioId?: string | null;
  items: NuevoItemInput[];
}

async function insertComponentes(
  tx: Prisma.TransactionClient,
  tenantId: string,
  itemRecetaId: string,
  componentes: NuevoComponenteInput[],
): Promise<void> {
  // `posicion` preserves the form's row order for etiqueta and ficha.
  for (const [posicion, c] of componentes.entries()) {
    await tx.componenteItemReceta.create({
      data: {
        tenantId,
        itemRecetaId,
        posicion,
        drogaId: c.drogaId,
        cantidad: c.cantidad,
        unidadMedidaId: c.unidadMedidaId,
        modoExpresion: c.modoExpresion,
        unidadReferenciaId: c.unidadReferenciaId ?? null,
        esPrincipioActivo: c.esPrincipioActivo,
        drogaAliasId: c.drogaAliasId ?? null,
      },
    });
  }
}

export async function buscarRecetaPorEnvio(tx: Prisma.TransactionClient, tenantId: string, envioId: string): Promise<{ id: string; numeroInterno: string } | null> {
  const row = await tx.receta.findFirst({ where: { tenantId, envioId }, select: { id: true, numeroInterno: true } });
  return row ? { id: row.id, numeroInterno: row.numeroInterno.toString() } : null;
}

export async function insertRecetaConItems(tx: Prisma.TransactionClient, input: NuevaRecetaInput): Promise<{ id: string; numeroInterno: string }> {
  const receta = await tx.receta.create({
    data: {
      tenantId: input.tenantId,
      // `numero_interno` is overwritten by DB trigger `fsj.receta_asignar_numero_interno()`.
      numeroInterno: 0,
      pacienteId: input.pacienteId,
      medicoId: input.medicoId,
      fechaPrescripcion: new Date(`${input.fechaPrescripcion}T00:00:00Z`),
      origen: input.origen,
      registradaPorId: input.registradaPorId,
      diagnosticoCodigo: input.diagnosticoCodigo,
      diagnosticoDescripcion: input.diagnosticoDescripcion,
      domicilioPaciente: input.domicilioPaciente,
      domicilioEntrega: input.domicilioEntrega,
      ...(input.pagada ? { pagada: true, pagadaEn: new Date(), pagadaPorId: input.registradaPorId } : {}),
      emisor: input.emisor ?? null,
      nroRecetaEmisor: input.nroRecetaEmisor ?? null,
      urlVerificacion: input.urlVerificacion ?? null,
      fechaValidaDesde: input.fechaValidaDesde ? new Date(`${input.fechaValidaDesde}T00:00:00Z`) : null,
      envioId: input.envioId ?? null,
    },
    select: { id: true, numeroInterno: true },
  });

  for (const item of input.items) {
    const createdItem = await tx.itemReceta.create({
      data: {
        tenantId: input.tenantId,
        recetaId: receta.id,
        descripcion: item.descripcion,
        formaFarmaceutica: item.formaFarmaceutica,
        cantidadUnidades: item.cantidadUnidades,
        fraccionDosisPorUnidad: item.fraccionDosisPorUnidad,
        cantidadTotal: item.cantidadTotal,
        unidadTotalId: item.unidadTotalId,
        observaciones: item.observaciones,
        posologia: item.posologia,
        duracionTratamientoDias: item.duracionTratamientoDias,
      },
      select: { id: true },
    });
    await insertComponentes(tx, input.tenantId, createdItem.id, item.componentes);
  }

  return { id: receta.id, numeroInterno: receta.numeroInterno.toString() };
}

export interface RecetaParaAccion {
  id: string;
  pacienteId: string;
  medicoId: string;
  fechaPrescripcion: Date;
  fechaValidaDesde: Date | null;
  origen: OrigenReceta;
  estado: EstadoReceta;
  motivoAnulacion: string | null;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  domicilioPaciente: string | null;
  domicilioEntrega: string | null;
}

const SELECT_PARA_ACCION = {
  id: true,
  pacienteId: true,
  medicoId: true,
  fechaPrescripcion: true,
  fechaValidaDesde: true,
  origen: true,
  estado: true,
  motivoAnulacion: true,
  diagnosticoCodigo: true,
  diagnosticoDescripcion: true,
  domicilioPaciente: true,
  domicilioEntrega: true,
} as const;

export async function getRecetaParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<RecetaParaAccion | null> {
  return tx.receta.findUnique({ where: { id, tenantId }, select: SELECT_PARA_ACCION }) as Promise<RecetaParaAccion | null>;
}

/** Locks target receta (`SELECT ... FOR UPDATE`) before any caller reads state; returns `false` if missing. */
export async function lockRecetaParaAccion(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM fsj.receta WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
  `;
  return rows.length === 1;
}

/** Mirrors `fsj.receta_assert_editable`: true if any ficha has a non-DESCARTADA preparación. */
export async function existeFichaConPreparacionParaReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1
      FROM fsj.ficha_tecnica ft
      JOIN fsj.item_receta ir ON ir.tenant_id = ft.tenant_id AND ir.id = ft.item_receta_id
      JOIN fsj.preparacion p ON p.tenant_id = ft.tenant_id AND p.ficha_tecnica_id = ft.id
      WHERE ft.tenant_id = ${tenantId}::uuid AND ir.receta_id = ${recetaId}::uuid AND p.estado <> 'DESCARTADA'
    ) AS exists
  `;
  return rows[0]?.exists ?? false;
}

export interface ComponenteDetalle {
  id: string;
  drogaId: string;
  drogaNombre: string;
  drogaAliasId: string | null;
  sinonimo: string | null;
  cantidad: string | null;
  unidadMedidaId: string;
  unidadMedidaSimbolo: string;
  modoExpresion: ModoExpresion;
  unidadReferenciaId: string | null;
  unidadReferenciaSimbolo: string | null;
  esPrincipioActivo: boolean;
  seDosificaEnUi: boolean;
}

export interface ItemDetalle {
  id: string;
  descripcion: string | null;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: number;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string | null;
  unidadTotalId: string | null;
  unidadTotalSimbolo: string | null;
  observaciones: string | null;
  posologia: string | null;
  duracionTratamientoDias: number | null;
  componentes: ComponenteDetalle[];
  /** Derived display hint (not a stored column) from `fsj.preparacion` / `fsj.asiento_recetario`. */
  estadoAsiento: "PENDIENTE" | "VIGENTE" | "SIN_EFECTO";
}

async function getEstadoAsientoPorItem(
  tx: Prisma.TransactionClient,
  tenantId: string,
  recetaId: string,
): Promise<Map<string, "PENDIENTE" | "VIGENTE" | "SIN_EFECTO">> {
  const rows = await tx.$queryRaw<{ item_id: string; estado: "PENDIENTE" | "VIGENTE" | "SIN_EFECTO" }[]>`
    SELECT
      ir.id AS item_id,
      CASE
        WHEN a.id IS NULL THEN 'PENDIENTE'
        WHEN a.estado = 'ANULADO' OR EXISTS (
          SELECT 1 FROM fsj.asiento_recetario r WHERE r.tenant_id = a.tenant_id AND r.asiento_original_id = a.id
        ) THEN 'SIN_EFECTO'
        ELSE 'VIGENTE'
      END AS estado
    FROM fsj.item_receta ir
    LEFT JOIN fsj.preparacion p ON p.tenant_id = ir.tenant_id AND p.item_receta_id = ir.id AND p.estado = 'CONFIRMADA'
    -- D8 (migration 0082): the SISTEMA asiento of the preparación, legacy per-ítem or por receta.
    LEFT JOIN fsj.v_asiento_sistema_preparacion v ON v.tenant_id = p.tenant_id AND v.preparacion_id = p.id
    LEFT JOIN fsj.asiento_recetario a ON a.tenant_id = v.tenant_id AND a.id = v.asiento_recetario_id
    WHERE ir.tenant_id = ${tenantId}::uuid AND ir.receta_id = ${recetaId}::uuid
  `;
  return new Map(rows.map((r) => [r.item_id, r.estado]));
}

export interface RecetaDetalle {
  id: string;
  numeroInterno: string;
  pacienteId: string;
  pacienteNombre: string;
  pacienteApellido: string;
  medicoId: string;
  medicoNombre: string;
  medicoApellido: string;
  medicoMatricula: string;
  fechaCreada: Date;
  fechaPrescripcion: Date;
  fechaValidaDesde: Date | null;
  fechaIngreso: Date;
  origen: OrigenReceta;
  estado: EstadoReceta;
  motivoAnulacion: string | null;
  registradaPorNombre: string;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  domicilioPaciente: string | null;
  domicilioEntrega: string | null;
  pagada: boolean;
  pagadaEn: Date | null;
  pagadaPorNombre: string | null;
  /** In a lote de archivo: entrega can no longer be reverted (openspec/specs/anular-entrega/spec.md). */
  archivada: boolean;
  /** Tenant time zone for formatting `pagadaEn` in local time. */
  zonaHoraria: string;
  emisor: string | null;
  nroRecetaEmisor: string | null;
  urlVerificacion: string | null;
  items: ItemDetalle[];
}

export async function getRecetaConItems(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<RecetaDetalle | null> {
  const receta = await tx.receta.findUnique({
    where: { id, tenantId },
    include: {
      paciente: { select: { nombre: true, apellido: true } },
      medico: { select: { nombre: true, apellido: true, matricula: true } },
      registradaPor: { select: { nombre: true, apellido: true } },
      pagadaPor: { select: { nombre: true, apellido: true } },
      items: {
        include: {
          unidadTotal: { select: { simbolo: true } },
          componentes: {
            include: {
              droga: { select: { nombre: true, seDosificaEnUi: true } },
              drogaAlias: { select: { texto: true } },
              unidadMedida: { select: { simbolo: true } },
              unidadReferencia: { select: { simbolo: true } },
            },
          },
        },
      },
    },
  });
  if (!receta) return null;

  const estadoAsientoPorItem = await getEstadoAsientoPorItem(tx, tenantId, receta.id);

  return {
    id: receta.id,
    numeroInterno: receta.numeroInterno.toString(),
    pacienteId: receta.pacienteId,
    pacienteNombre: receta.paciente.nombre,
    pacienteApellido: receta.paciente.apellido,
    medicoId: receta.medicoId,
    medicoNombre: receta.medico.nombre,
    medicoApellido: receta.medico.apellido,
    medicoMatricula: receta.medico.matricula,
    fechaCreada: receta.fechaCreada,
    fechaPrescripcion: receta.fechaPrescripcion,
    fechaValidaDesde: receta.fechaValidaDesde,
    fechaIngreso: receta.fechaIngreso,
    origen: receta.origen,
    estado: receta.estado,
    motivoAnulacion: receta.motivoAnulacion,
    registradaPorNombre: `${receta.registradaPor.apellido}, ${receta.registradaPor.nombre}`,
    diagnosticoCodigo: receta.diagnosticoCodigo,
    diagnosticoDescripcion: receta.diagnosticoDescripcion,
    domicilioPaciente: receta.domicilioPaciente,
    domicilioEntrega: receta.domicilioEntrega,
    pagada: receta.pagada,
    pagadaEn: receta.pagadaEn,
    pagadaPorNombre: receta.pagadaPor ? `${receta.pagadaPor.apellido}, ${receta.pagadaPor.nombre}` : null,
    archivada: receta.loteArchivoId !== null,
    zonaHoraria: await zonaHorariaTenant(tx, tenantId),
    emisor: receta.emisor,
    nroRecetaEmisor: receta.nroRecetaEmisor,
    urlVerificacion: receta.urlVerificacion,
    items: receta.items.map((item) => ({
      id: item.id,
      descripcion: item.descripcion,
      formaFarmaceutica: item.formaFarmaceutica,
      cantidadUnidades: item.cantidadUnidades,
      fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString(),
      cantidadTotal: item.cantidadTotal ? item.cantidadTotal.toString() : null,
      unidadTotalId: item.unidadTotalId,
      unidadTotalSimbolo: item.unidadTotal?.simbolo ?? null,
      observaciones: item.observaciones,
      posologia: item.posologia,
      duracionTratamientoDias: item.duracionTratamientoDias,
      estadoAsiento: estadoAsientoPorItem.get(item.id) ?? "PENDIENTE",
      componentes: ordenarComponentes(
        item.componentes.map((c) => ({
          id: c.id,
          drogaId: c.drogaId,
          drogaNombre: c.droga.nombre,
          drogaAliasId: c.drogaAliasId,
          sinonimo: c.drogaAlias?.texto ?? null,
          cantidad: c.cantidad ? c.cantidad.toString() : null,
          unidadMedidaId: c.unidadMedidaId,
          unidadMedidaSimbolo: simboloParaMostrar(c.modoExpresion, c.unidadMedida.simbolo, c.unidadReferencia?.simbolo ?? null),
          modoExpresion: c.modoExpresion,
          unidadReferenciaId: c.unidadReferenciaId,
          unidadReferenciaSimbolo: c.unidadReferencia?.simbolo ?? null,
          esPrincipioActivo: c.esPrincipioActivo,
          seDosificaEnUi: c.droga.seDosificaEnUi,
          posicion: c.posicion,
        })),
      ),
    })),
  };
}

export interface EditarRecetaHeaderInput {
  id: string;
  pacienteId: string;
  medicoId: string;
  fechaPrescripcion: string;
  fechaValidaDesde: string | null;
  origen: OrigenReceta;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  domicilioPaciente: string | null;
  domicilioEntrega: string | null;
}

export interface EditarRecetaHeaderVersion {
  pacienteId: string;
  medicoId: string;
  fechaPrescripcion: string;
  fechaValidaDesde: string | null;
  origen: OrigenReceta;
  diagnosticoCodigo: string | null;
  diagnosticoDescripcion: string | null;
  domicilioPaciente: string | null;
  domicilioEntrega: string | null;
}

export async function updateRecetaHeader(
  tx: Prisma.TransactionClient,
  tenantId: string,
  input: EditarRecetaHeaderInput,
  version: EditarRecetaHeaderVersion,
): Promise<boolean> {
  const result = await tx.receta.updateMany({
    where: {
      id: input.id,
      tenantId,
      pacienteId: version.pacienteId,
      medicoId: version.medicoId,
      fechaPrescripcion: new Date(`${version.fechaPrescripcion}T00:00:00Z`),
      fechaValidaDesde: version.fechaValidaDesde ? new Date(`${version.fechaValidaDesde}T00:00:00Z`) : null,
      origen: version.origen,
      diagnosticoCodigo: version.diagnosticoCodigo,
      diagnosticoDescripcion: version.diagnosticoDescripcion,
      domicilioPaciente: version.domicilioPaciente,
      domicilioEntrega: version.domicilioEntrega,
    },
    data: {
      pacienteId: input.pacienteId,
      medicoId: input.medicoId,
      fechaPrescripcion: new Date(`${input.fechaPrescripcion}T00:00:00Z`),
      fechaValidaDesde: input.fechaValidaDesde ? new Date(`${input.fechaValidaDesde}T00:00:00Z`) : null,
      origen: input.origen,
      diagnosticoCodigo: input.diagnosticoCodigo,
      diagnosticoDescripcion: input.diagnosticoDescripcion,
      domicilioPaciente: input.domicilioPaciente,
      domicilioEntrega: input.domicilioEntrega,
    },
  });
  return result.count === 1;
}

/** Items with a ficha_tecnica or cotización cannot be deleted (insert-only tables with no ON DELETE cascade). */
export async function itemsConFichaOCotizacion(tx: Prisma.TransactionClient, tenantId: string, itemIds: string[]): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const fichas = await tx.fichaTecnica.findMany({ where: { tenantId, itemRecetaId: { in: itemIds } }, select: { itemRecetaId: true }, distinct: ["itemRecetaId"] });
  const cotizaciones = await tx.cotizacion.findMany({ where: { tenantId, itemRecetaId: { in: itemIds } }, select: { itemRecetaId: true }, distinct: ["itemRecetaId"] });
  return new Set([...fichas, ...cotizaciones].map((r) => r.itemRecetaId));
}

export async function listItemIds(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<string[]> {
  const rows = await tx.itemReceta.findMany({ where: { tenantId, recetaId }, select: { id: true } });
  return rows.map((r) => r.id);
}

export interface ItemDeseado {
  id?: string;
  descripcion: string | null;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: number;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string | null;
  unidadTotalId: string | null;
  observaciones: string | null;
  posologia: string | null;
  duracionTratamientoDias: number | null;
  componentes: NuevoComponenteInput[];
}

/**
 * Diffs items by id and replaces each item's componentes wholesale (id instability is safe because nothing
 * references `componente_item_receta.id` while PENDIENTE_PREPARACION). Relies on DB trigger INV-R11.
 */
export async function reemplazarItemsReceta(tx: Prisma.TransactionClient, tenantId: string, recetaId: string, items: ItemDeseado[]): Promise<void> {
  const actuales = await tx.itemReceta.findMany({ where: { tenantId, recetaId }, select: { id: true } });
  const actualesIds = new Set(actuales.map((i) => i.id));
  const enviadosIds = new Set(items.filter((i) => i.id).map((i) => i.id!));

  const aBorrar = [...actualesIds].filter((id) => !enviadosIds.has(id));
  for (const itemId of aBorrar) {
    await tx.componenteItemReceta.deleteMany({ where: { tenantId, itemRecetaId: itemId } });
    await tx.itemReceta.delete({ where: { id: itemId } });
  }

  for (const item of items) {
    let itemId: string;
    if (item.id) {
      await tx.itemReceta.update({
        where: { id: item.id },
        data: {
          descripcion: item.descripcion,
          formaFarmaceutica: item.formaFarmaceutica,
          cantidadUnidades: item.cantidadUnidades,
          fraccionDosisPorUnidad: item.fraccionDosisPorUnidad,
          cantidadTotal: item.cantidadTotal,
          unidadTotalId: item.unidadTotalId,
          observaciones: item.observaciones,
          posologia: item.posologia,
          duracionTratamientoDias: item.duracionTratamientoDias,
        },
      });
      itemId = item.id;
      await tx.componenteItemReceta.deleteMany({ where: { tenantId, itemRecetaId: itemId } });
    } else {
      const created = await tx.itemReceta.create({
        data: {
          tenantId,
          recetaId,
          descripcion: item.descripcion,
          formaFarmaceutica: item.formaFarmaceutica,
          cantidadUnidades: item.cantidadUnidades,
          fraccionDosisPorUnidad: item.fraccionDosisPorUnidad,
          cantidadTotal: item.cantidadTotal,
          unidadTotalId: item.unidadTotalId,
          observaciones: item.observaciones,
          posologia: item.posologia,
          duracionTratamientoDias: item.duracionTratamientoDias,
        },
        select: { id: true },
      });
      itemId = created.id;
    }
    await insertComponentes(tx, tenantId, itemId, item.componentes);
  }
}

export async function itemsConPreparacionIniciada(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ item_receta_id: string }[]>`
    SELECT DISTINCT p.item_receta_id
    FROM fsj.preparacion p
    JOIN fsj.item_receta ir ON ir.tenant_id = p.tenant_id AND ir.id = p.item_receta_id
    WHERE p.tenant_id = ${tenantId}::uuid AND ir.receta_id = ${recetaId}::uuid AND p.estado = 'INICIADA'
  `;
  return rows.map((r) => r.item_receta_id);
}

export async function anularReceta(tx: Prisma.TransactionClient, tenantId: string, id: string, motivo: string): Promise<void> {
  await tx.receta.update({ where: { id, tenantId }, data: { estado: "ANULADA", motivoAnulacion: motivo } });
}

export interface PagoDeReceta {
  id: string;
  estado: EstadoReceta;
  pagada: boolean;
  pagadaEn: Date | null;
  pagadaPorId: string | null;
}

/** Call after `lockRecetaParaAccion`. */
export async function getPagoDeReceta(tx: Prisma.TransactionClient, tenantId: string, id: string): Promise<PagoDeReceta | null> {
  return tx.receta.findUnique({ where: { id, tenantId }, select: { id: true, estado: true, pagada: true, pagadaEn: true, pagadaPorId: true } });
}

/** Updates all three payment columns together to satisfy DB constraint `receta_pagada_check`. */
export async function setPagoDeReceta(tx: Prisma.TransactionClient, tenantId: string, id: string, pagada: boolean, usuarioId: string): Promise<void> {
  await tx.receta.update({
    where: { id, tenantId },
    data: pagada ? { pagada: true, pagadaEn: new Date(), pagadaPorId: usuarioId } : { pagada: false, pagadaEn: null, pagadaPorId: null },
  });
}

export interface ListRecetasFilter {
  tenantId: string;
  estado?: EstadoReceta;
  pacienteId?: string;
  medicoId?: string;
  paciente?: string;
  medico?: string;
  numeroInterno?: string;
  desde?: string;
  hasta?: string;
  ingresoDesde?: string;
  ingresoHasta?: string;
  pago?: FiltroPagoReceta;
  page: number;
  pageSize: number;
}

export interface RecetaListItem {
  id: string;
  numeroInterno: string;
  pacienteNombre: string;
  pacienteApellido: string;
  medicoNombre: string;
  medicoApellido: string;
  fechaPrescripcion: Date;
  origen: OrigenReceta;
  estado: EstadoReceta;
}

export interface RecetaListadoItem extends RecetaListItem {
  fechaIngreso: Date;
  pagada: boolean;
  /** Mirrors `editarReceta` editability (minus permiso): PENDIENTE_PREPARACION and no active preparación. */
  editable: boolean;
}

export interface ListRecetasResult {
  items: RecetaListadoItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Tenant time zone for formatting `fechaIngreso` in local time. */
  zonaHoraria: string;
}

async function recetasConFichaConPreparacion(tx: Prisma.TransactionClient, tenantId: string, recetaIds: string[]): Promise<Set<string>> {
  if (recetaIds.length === 0) return new Set();
  const rows = await tx.$queryRaw<{ receta_id: string }[]>`
    SELECT DISTINCT ir.receta_id
    FROM fsj.ficha_tecnica ft
    JOIN fsj.item_receta ir ON ir.tenant_id = ft.tenant_id AND ir.id = ft.item_receta_id
    JOIN fsj.preparacion p ON p.tenant_id = ft.tenant_id AND p.ficha_tecnica_id = ft.id
    WHERE ft.tenant_id = ${tenantId}::uuid AND ir.receta_id = ANY(${recetaIds}::uuid[]) AND p.estado <> 'DESCARTADA'
  `;
  return new Set(rows.map((r) => r.receta_id));
}

async function buildWhere(tx: Prisma.TransactionClient, filter: ListRecetasFilter, zonaHoraria: string): Promise<Prisma.RecetaWhereInput> {
  const where: Prisma.RecetaWhereInput = { tenantId: filter.tenantId };
  const and: Prisma.RecetaWhereInput[] = [];
  if (filter.estado) where.estado = filter.estado;
  if (filter.pacienteId) where.pacienteId = filter.pacienteId;
  if (filter.medicoId) where.medicoId = filter.medicoId;
  const paciente = filter.paciente?.trim();
  if (paciente) {
    const porNombre = await buscarPersonasPorNombre(tx, "paciente", filter.tenantId, paciente);
    and.push({ OR: [{ pacienteId: { in: porNombre } }, { paciente: { dni: { contains: paciente } } }, { paciente: { cuil: { contains: paciente } } }] });
  }
  const medico = filter.medico?.trim();
  if (medico) {
    const porNombre = await buscarPersonasPorNombre(tx, "medico", filter.tenantId, medico);
    and.push({ OR: [{ medicoId: { in: porNombre } }, { medico: { matricula: { contains: medico, mode: "insensitive" } } }] });
  }
  if (and.length > 0) where.AND = and;
  if (filter.pago) where.pagada = filter.pago === "pagadas";
  if (filter.numeroInterno && filter.numeroInterno.trim().length > 0) {
    const parsed = BigInt(filter.numeroInterno.trim().replace(/[^0-9]/g, "") || "-1");
    where.numeroInterno = parsed >= BigInt(0) ? parsed : BigInt(-1);
  }
  if (filter.desde || filter.hasta) {
    where.fechaPrescripcion = {
      ...(filter.desde ? { gte: new Date(`${filter.desde}T00:00:00Z`) } : {}),
      ...(filter.hasta ? { lte: new Date(`${filter.hasta}T00:00:00Z`) } : {}),
    };
  }
  if (filter.ingresoDesde || filter.ingresoHasta) {
    // Calendar days in the pharmacy's time zone, not UTC (fecha_ingreso is a timestamptz).
    const { desde, hastaExclusivo } = rangoDeJornadas(filter.ingresoDesde, filter.ingresoHasta, zonaHoraria);
    where.fechaIngreso = {
      ...(desde ? { gte: desde } : {}),
      ...(hastaExclusivo ? { lt: hastaExclusivo } : {}),
    };
  }
  return where;
}

export async function listRecetas(tx: Prisma.TransactionClient, filter: ListRecetasFilter): Promise<ListRecetasResult> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: filter.tenantId }, select: { zonaHoraria: true } });
  const where = await buildWhere(tx, filter, tenant.zonaHoraria);
  const skip = (filter.page - 1) * filter.pageSize;

  const rows = await tx.receta.findMany({
    where,
    orderBy: [{ fechaIngreso: "desc" }],
    skip,
    take: filter.pageSize,
    select: {
      id: true,
      numeroInterno: true,
      fechaPrescripcion: true,
      fechaIngreso: true,
      origen: true,
      estado: true,
      pagada: true,
      paciente: { select: { nombre: true, apellido: true } },
      medico: { select: { nombre: true, apellido: true } },
    },
  });
  // Skip COUNT round trip when a short page already determines the total.
  const paginaCorta = rows.length < filter.pageSize && (skip === 0 || rows.length > 0);
  const total = paginaCorta ? skip + rows.length : await tx.receta.count({ where });

  const pendientes = rows.filter((r) => r.estado === "PENDIENTE_PREPARACION").map((r) => r.id);
  const conPreparacion = await recetasConFichaConPreparacion(tx, filter.tenantId, pendientes);

  return {
    items: rows.map((r) => ({
      id: r.id,
      numeroInterno: r.numeroInterno.toString(),
      pacienteNombre: r.paciente.nombre,
      pacienteApellido: r.paciente.apellido,
      medicoNombre: r.medico.nombre,
      medicoApellido: r.medico.apellido,
      fechaPrescripcion: r.fechaPrescripcion,
      fechaIngreso: r.fechaIngreso,
      origen: r.origen,
      estado: r.estado,
      pagada: r.pagada,
      editable: r.estado === "PENDIENTE_PREPARACION" && !conPreparacion.has(r.id),
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
    zonaHoraria: tenant.zonaHoraria,
  };
}

export interface CountRecetasPorEstadoItem {
  estado: EstadoReceta;
  cantidad: number;
}

export async function zonaHorariaTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { zonaHoraria: true } });
  return tenant.zonaHoraria;
}

export async function countRecetasPorEstado(tx: Prisma.TransactionClient, tenantId: string, ingresoDesde?: Date): Promise<CountRecetasPorEstadoItem[]> {
  const where: Prisma.RecetaWhereInput = { tenantId, ...(ingresoDesde ? { fechaIngreso: { gte: ingresoDesde } } : {}) };
  const rows = await tx.receta.groupBy({ by: ["estado"], where, _count: { _all: true } });
  return rows.map((row) => ({ estado: row.estado, cantidad: row._count._all }));
}

export interface ListRecetasPorEstadoFilter {
  tenantId: string;
  estado?: EstadoReceta;
  ingresoDesde?: string;
  ingresoHasta?: string;
  page: number;
  pageSize: number;
}

async function buildWherePorEstado(
  tx: Prisma.TransactionClient,
  filter: Pick<ListRecetasPorEstadoFilter, "tenantId" | "estado" | "ingresoDesde" | "ingresoHasta">,
): Promise<Prisma.RecetaWhereInput> {
  const where: Prisma.RecetaWhereInput = { tenantId: filter.tenantId };
  if (filter.estado) where.estado = filter.estado;
  if (filter.ingresoDesde || filter.ingresoHasta) {
    // Calendar days in the pharmacy's time zone, not UTC (fecha_ingreso is a timestamptz).
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: filter.tenantId }, select: { zonaHoraria: true } });
    const { desde, hastaExclusivo } = rangoDeJornadas(filter.ingresoDesde, filter.ingresoHasta, tenant.zonaHoraria);
    where.fechaIngreso = {
      ...(desde ? { gte: desde } : {}),
      ...(hastaExclusivo ? { lt: hastaExclusivo } : {}),
    };
  }
  return where;
}

export async function listRecetasPorEstado(
  tx: Prisma.TransactionClient,
  filter: ListRecetasPorEstadoFilter,
): Promise<{ items: (RecetaListItem & { fechaIngreso: Date })[]; total: number; page: number; pageSize: number }> {
  const where = await buildWherePorEstado(tx, filter);
  const skip = (filter.page - 1) * filter.pageSize;

  const total = await tx.receta.count({ where });
  const rows = await tx.receta.findMany({
    where,
    orderBy: [{ fechaIngreso: "desc" }],
    skip,
    take: filter.pageSize,
    select: {
      id: true,
      numeroInterno: true,
      fechaPrescripcion: true,
      fechaIngreso: true,
      origen: true,
      estado: true,
      paciente: { select: { nombre: true, apellido: true } },
      medico: { select: { nombre: true, apellido: true } },
    },
  });

  return {
    items: rows.map((r) => ({
      id: r.id,
      numeroInterno: r.numeroInterno.toString(),
      pacienteNombre: r.paciente.nombre,
      pacienteApellido: r.paciente.apellido,
      medicoNombre: r.medico.nombre,
      medicoApellido: r.medico.apellido,
      fechaPrescripcion: r.fechaPrescripcion,
      fechaIngreso: r.fechaIngreso,
      origen: r.origen,
      estado: r.estado,
    })),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

export interface ItemParaResumenPago {
  id: string;
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: number;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string | null;
  unidadTotalId: string | null;
  componentes: {
    drogaId: string;
    cantidad: string | null;
    unidadMedidaId: string;
    modoExpresion: ModoExpresion;
    unidadReferenciaId: string | null;
    drogaAliasId: string | null;
  }[];
  ultimaCotizacion: {
    /** With IVA; falls back to `costoInsumos` for legacy cotizaciones stored without IVA. */
    costoConIva: string;
    precioFinal: string;
  } | null;
  ultimaFichaLineas:
    | {
        drogaId: string;
        drogaNombre: string;
        unidadSimbolo: string;
        unidad: { factorABase: string; tipoMagnitud: TipoMagnitud };
        cantidadAPesar: string | null;
        esEnraseManual: boolean;
        orden: number;
      }[]
    | null;
}

export async function getItemsParaResumenPago(tx: Prisma.TransactionClient, tenantId: string, recetaId: string): Promise<ItemParaResumenPago[] | null> {
  const receta = await tx.receta.findUnique({
    where: { id: recetaId, tenantId },
    select: {
      // Same item order as `getReceta` (no orderBy) so "Ítem N" matches the detail page.
      items: {
        select: {
          id: true,
          formaFarmaceutica: true,
          cantidadUnidades: true,
          fraccionDosisPorUnidad: true,
          cantidadTotal: true,
          unidadTotalId: true,
          componentes: {
            orderBy: [{ posicion: "asc" }, { id: "asc" }],
            select: {
              drogaId: true,
              cantidad: true,
              unidadMedidaId: true,
              modoExpresion: true,
              unidadReferenciaId: true,
              drogaAliasId: true,
            },
          },
          cotizaciones: {
            orderBy: { calculadaEn: "desc" },
            take: 1,
            select: { costoInsumos: true, costoInsumosConIva: true, precioFinal: true },
          },
          fichas: {
            orderBy: { version: "desc" },
            take: 1,
            select: {
              lineas: {
                orderBy: { orden: "asc" },
                select: {
                  drogaId: true,
                  drogaNombre: true,
                  cantidadAPesar: true,
                  esEnraseManual: true,
                  orden: true,
                  unidadMedida: { select: { simbolo: true, factorABase: true, tipoMagnitud: true } },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!receta) return null;

  return receta.items.map((item) => {
    const cot = item.cotizaciones[0];
    const ficha = item.fichas[0];
    return {
      id: item.id,
      formaFarmaceutica: item.formaFarmaceutica,
      cantidadUnidades: item.cantidadUnidades,
      fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString(),
      cantidadTotal: item.cantidadTotal ? item.cantidadTotal.toString() : null,
      unidadTotalId: item.unidadTotalId,
      componentes: item.componentes.map((c) => ({
        drogaId: c.drogaId,
        cantidad: c.cantidad ? c.cantidad.toString() : null,
        unidadMedidaId: c.unidadMedidaId,
        modoExpresion: c.modoExpresion,
        unidadReferenciaId: c.unidadReferenciaId,
        drogaAliasId: c.drogaAliasId,
      })),
      ultimaCotizacion: cot ? { costoConIva: (cot.costoInsumosConIva ?? cot.costoInsumos).toString(), precioFinal: cot.precioFinal.toString() } : null,
      ultimaFichaLineas: ficha
        ? ficha.lineas.map((l) => ({
            drogaId: l.drogaId,
            drogaNombre: l.drogaNombre,
            unidadSimbolo: l.unidadMedida.simbolo,
            unidad: { factorABase: l.unidadMedida.factorABase.toString(), tipoMagnitud: l.unidadMedida.tipoMagnitud },
            cantidadAPesar: l.cantidadAPesar ? l.cantidadAPesar.toString() : null,
            esEnraseManual: l.esEnraseManual,
            orden: l.orden,
          }))
        : null,
    };
  });
}
