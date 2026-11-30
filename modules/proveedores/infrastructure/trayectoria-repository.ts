/**
 * Trayectoria queries (openspec/specs/trayectoria-proveedor/spec.md). Uses explicit selects
 * everywhere because `schema.prisma` declares dropped receta columns and Ley 25.326 forbids
 * reaching `receta`/`paciente`; stock counters and money are aggregated in SQL, not JS.
 */
import type { Prisma } from "@/generated/prisma/client";
import {
  CORRECCIONES_POR_PARTIDA_MAX,
  MOVIMIENTOS_POR_PARTIDA_MAX,
  PREPARACIONES_POR_PARTIDA_MAX,
  calcularPaginacion,
  filtrarDrogasDelProveedor,
  parseDiasAlertaVencimiento,
} from "../domain/trayectoria";
import type {
  AccesoTrayectoriaProveedor,
  AuditoriaCostoCruda,
  ContralorCrudo,
  DrogaOpcion,
  MovimientoCrudo,
  PartidaCruda,
  PreparacionCruda,
  ProveedorTrayectoria,
  ResumenCrudo,
  TipoMovimientoValor,
  TotalesCostoCrudos,
  TrayectoriaProveedorCruda,
  UsuarioNombre,
} from "../domain/trayectoria";

export type BloquesTrayectoriaProveedor = Pick<AccesoTrayectoriaProveedor, "costos" | "preparaciones" | "contralor" | "correcciones">;

export async function readProveedor(tx: Prisma.TransactionClient, tenantId: string, proveedorId: string): Promise<ProveedorTrayectoria | null> {
  return tx.proveedor.findUnique({
    where: { id: proveedorId, tenantId },
    select: { id: true, razonSocial: true, cuit: true, fechaBaja: true, motivoBaja: true },
  });
}

export async function readJornadaActual(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ jornada: string }[]>`
    SELECT fsj.jornada_actual(${tenantId}::uuid)::text AS jornada
  `;
  if (!rows[0]) throw new Error(`readJornadaActual: no row for tenant ${tenantId}`);
  return rows[0].jornada;
}

export async function readDiasAlerta(tx: Prisma.TransactionClient, tenantId: string): Promise<number> {
  const row = await tx.parametro.findUnique({
    where: { tenantId_clave: { tenantId, clave: "dias_alerta_vencimiento_partida" } },
    select: { valor: true },
  });
  return parseDiasAlertaVencimiento(row?.valor);
}

/** Uses the same `jornada` and alert predicates as /stock so counters never disagree. */
export async function readResumen(tx: Prisma.TransactionClient, tenantId: string, proveedorId: string, jornada: string, diasAlerta: number): Promise<ResumenCrudo> {
  const rows = await tx.$queryRaw<
    { partidas: number; drogas_distintas: number; ultimo_ingreso: Date | null; vencidas_con_saldo: number; por_vencer: number }[]
  >`
    SELECT
      count(*)::int AS partidas,
      count(DISTINCT p.droga_id)::int AS drogas_distintas,
      max(p.fecha_ingreso) AS ultimo_ingreso,
      (count(*) FILTER (WHERE p.cantidad_disponible > 0 AND p.fecha_vencimiento_vigente < ${jornada}::date))::int AS vencidas_con_saldo,
      (count(*) FILTER (
        WHERE p.cantidad_disponible > 0
          AND p.fecha_vencimiento_vigente >= ${jornada}::date
          AND p.fecha_vencimiento_vigente <= (${jornada}::date + (${diasAlerta}::int || ' days')::interval)
      ))::int AS por_vencer
    FROM fsj.partida p
    WHERE p.tenant_id = ${tenantId}::uuid AND p.proveedor_id = ${proveedorId}::uuid
  `;
  const r = rows[0];
  if (!r) return { partidas: 0, drogasDistintas: 0, ultimoIngreso: null, vencidasConSaldo: 0, porVencer: 0 };
  return {
    partidas: r.partidas,
    drogasDistintas: r.drogas_distintas,
    ultimoIngreso: r.ultimo_ingreso,
    vencidasConSaldo: r.vencidas_con_saldo,
    porVencer: r.por_vencer,
  };
}

export async function readTotalesCosto(tx: Prisma.TransactionClient, tenantId: string, proveedorId: string): Promise<TotalesCostoCrudos> {
  const rows = await tx.$queryRaw<{ total_comprado: string; stock_valorizado: string }[]>`
    SELECT
      coalesce(sum(p.cantidad_inicial * p.costo_unitario), 0)::text AS total_comprado,
      coalesce(sum(p.cantidad_disponible * p.costo_unitario), 0)::text AS stock_valorizado
    FROM fsj.partida p
    WHERE p.tenant_id = ${tenantId}::uuid AND p.proveedor_id = ${proveedorId}::uuid
  `;
  const r = rows[0];
  return { totalComprado: r?.total_comprado ?? "0", stockValorizado: r?.stock_valorizado ?? "0" };
}

/** Shared by the page query and its count so pagination and rows always agree. */
function partidasWhere(tenantId: string, proveedorId: string, drogaIds: readonly string[]) {
  return { tenantId, proveedorId, ...(drogaIds.length > 0 ? { drogaId: { in: [...drogaIds] } } : {}) } satisfies Prisma.PartidaWhereInput;
}

export async function readDrogasDisponibles(tx: Prisma.TransactionClient, tenantId: string, proveedorId: string): Promise<DrogaOpcion[]> {
  return tx.droga.findMany({
    where: { tenantId, partidas: { some: { tenantId, proveedorId } } },
    orderBy: [{ nombre: "asc" }, { id: "asc" }],
    select: { id: true, nombre: true },
  });
}

export async function countPartidasFiltradas(tx: Prisma.TransactionClient, tenantId: string, proveedorId: string, drogaIds: readonly string[]): Promise<number> {
  return tx.partida.count({ where: partidasWhere(tenantId, proveedorId, drogaIds) });
}

function partidaSelect(costos: boolean) {
  return {
    id: true,
    lote: true,
    fechaIngreso: true,
    // Vencimiento vigente (openspec/specs/reanalisis-partida/spec.md).
    fechaVencimientoVigente: true,
    fechaApertura: true,
    cantidadInicial: true,
    cantidadDisponible: true,
    ...(costos ? { costoUnitario: true } : {}),
    droga: { select: { nombre: true, tipoControl: true, unidadBaseId: true, unidadBase: { select: { simbolo: true } } } },
  } satisfies Prisma.PartidaSelect;
}

export async function readPartidasPagina(
  tx: Prisma.TransactionClient,
  tenantId: string,
  proveedorId: string,
  page: number,
  pageSize: number,
  costos: boolean,
  drogaIds: readonly string[] = [],
): Promise<PartidaCruda[]> {
  const rows = await tx.partida.findMany({
    where: partidasWhere(tenantId, proveedorId, drogaIds),
    // `id` as tie-break keeps pages stable when two partidas share a fechaIngreso.
    orderBy: [{ fechaIngreso: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: partidaSelect(costos),
  });
  return rows.map((r) => ({
    id: r.id,
    drogaNombre: r.droga.nombre,
    esControlada: r.droga.tipoControl !== "NINGUNO",
    unidadBaseId: r.droga.unidadBaseId,
    unidadBaseSimbolo: r.droga.unidadBase.simbolo,
    lote: r.lote,
    fechaIngreso: r.fechaIngreso,
    fechaVencimiento: r.fechaVencimientoVigente,
    fechaApertura: r.fechaApertura,
    cantidadInicial: r.cantidadInicial.toString(),
    cantidadDisponible: r.cantidadDisponible.toString(),
    costoUnitario: "costoUnitario" in r && r.costoUnitario !== undefined ? r.costoUnitario.toString() : null,
  }));
}

/** Uses LATERAL LIMIT per partida for a bounded index scan so cost stays flat regardless of history length. */
export async function readMovimientos(tx: Prisma.TransactionClient, tenantId: string, partidaIds: string[]): Promise<MovimientoCrudo[]> {
  const rows = await tx.$queryRaw<
    {
      id: string;
      partida_id: string;
      tipo: TipoMovimientoValor;
      cantidad: string;
      motivo_ajuste: string | null;
      observacion: string | null;
      registrado_en: Date;
      registrado_por_id: string;
      autorizado_por_id: string | null;
    }[]
  >`
    SELECT m.id, m.partida_id, m.tipo, m.cantidad, m.motivo_ajuste, m.observacion, m.registrado_en, m.registrado_por_id, m.autorizado_por_id
    FROM unnest(${partidaIds}::uuid[]) AS p(id)
    CROSS JOIN LATERAL (
      SELECT
        ms.id,
        ms.partida_id,
        ms.tipo::text AS tipo,
        ms.cantidad::text AS cantidad,
        ms.motivo_ajuste::text AS motivo_ajuste,
        ms.observacion,
        ms.registrado_en,
        ms.registrado_por_id,
        ms.autorizado_por_id
      FROM fsj.movimiento_stock ms
      WHERE ms.tenant_id = ${tenantId}::uuid AND ms.partida_id = p.id
      ORDER BY ms.registrado_en DESC, ms.id DESC
      LIMIT ${MOVIMIENTOS_POR_PARTIDA_MAX}::int
    ) m
    ORDER BY m.partida_id, m.registrado_en DESC, m.id DESC
  `;
  if (rows.length === 0) return [];

  const totales = await tx.$queryRaw<{ partida_id: string; total: number }[]>`
    SELECT ms.partida_id, count(*)::int AS total
    FROM fsj.movimiento_stock ms
    WHERE ms.tenant_id = ${tenantId}::uuid AND ms.partida_id = ANY(${partidaIds}::uuid[])
    GROUP BY ms.partida_id
  `;
  const totalPorPartida = new Map(totales.map((t) => [t.partida_id, t.total]));
  return rows.map((r) => ({
    id: r.id,
    partidaId: r.partida_id,
    tipo: r.tipo,
    cantidad: r.cantidad,
    motivoAjuste: r.motivo_ajuste,
    observacion: r.observacion,
    registradoEn: r.registrado_en,
    registradoPorId: r.registrado_por_id,
    autorizadoPorId: r.autorizado_por_id,
    totalDePartida: totalPorPartida.get(r.partida_id) ?? rows.filter((x) => x.partida_id === r.partida_id).length,
  }));
}

export async function readUsuarios(tx: Prisma.TransactionClient, tenantId: string, usuarioIds: string[]): Promise<UsuarioNombre[]> {
  if (usuarioIds.length === 0) return [];
  return tx.usuario.findMany({
    where: { tenantId, id: { in: usuarioIds } },
    select: { id: true, nombre: true, apellido: true },
  });
}

/** Stops at `fsj.preparacion` (never `receta`/`paciente` or `motivo_descarte`) and bounds per-partida scans via LATERAL. */
export async function readPreparaciones(tx: Prisma.TransactionClient, tenantId: string, partidaIds: string[]): Promise<PreparacionCruda[]> {
  const rows = await tx.$queryRaw<
    {
      partida_id: string;
      id: string;
      estado: PreparacionCruda["estado"];
      iniciada_en: Date;
      confirmada_en: Date | null;
      descartada_en: Date | null;
    }[]
  >`
    SELECT r.partida_id, pr.id, pr.estado::text AS estado, pr.iniciada_en, pr.confirmada_en, pr.descartada_en
    FROM (
      SELECT x.partida_id, x.preparacion_id, max(x.registrado_en) AS ultimo
      FROM unnest(${partidaIds}::uuid[]) AS p(id)
      CROSS JOIN LATERAL (
        SELECT ms.partida_id, ms.preparacion_id, ms.registrado_en
        FROM fsj.movimiento_stock ms
        WHERE ms.tenant_id = ${tenantId}::uuid AND ms.partida_id = p.id AND ms.preparacion_id IS NOT NULL
        ORDER BY ms.registrado_en DESC, ms.id DESC
        LIMIT ${PREPARACIONES_POR_PARTIDA_MAX}::int
      ) x
      GROUP BY x.partida_id, x.preparacion_id
    ) r
    JOIN fsj.preparacion pr ON pr.tenant_id = ${tenantId}::uuid AND pr.id = r.preparacion_id
    ORDER BY r.partida_id, r.ultimo DESC, pr.id DESC
  `;
  if (rows.length === 0) return [];

  const totales = await tx.$queryRaw<{ partida_id: string; total: number }[]>`
    SELECT ms.partida_id, count(DISTINCT ms.preparacion_id)::int AS total
    FROM fsj.movimiento_stock ms
    WHERE ms.tenant_id = ${tenantId}::uuid AND ms.partida_id = ANY(${partidaIds}::uuid[]) AND ms.preparacion_id IS NOT NULL
    GROUP BY ms.partida_id
  `;
  const totalPorPartida = new Map(totales.map((t) => [t.partida_id, t.total]));
  return rows.map((r) => ({
    partidaId: r.partida_id,
    id: r.id,
    estado: r.estado,
    iniciadaEn: r.iniciada_en,
    confirmadaEn: r.confirmada_en,
    descartadaEn: r.descartada_en,
    totalDePartida: totalPorPartida.get(r.partida_id) ?? rows.filter((x) => x.partida_id === r.partida_id).length,
  }));
}

/** LEFT JOIN because controlled partidas entered before active contralor have no asiento. */
export async function readContralor(tx: Prisma.TransactionClient, tenantId: string, partidaIds: string[]): Promise<ContralorCrudo[]> {
  const rows = await tx.$queryRaw<{ partida_id: string; numero_vale_adquisicion: string | null; numero_asiento: string | null }[]>`
    SELECT ms.partida_id, ms.numero_vale_adquisicion, ac.numero_correlativo::text AS numero_asiento
    FROM fsj.movimiento_stock ms
    LEFT JOIN fsj.asiento_contralor ac ON ac.tenant_id = ${tenantId}::uuid AND ac.movimiento_stock_id = ms.id
    WHERE ms.tenant_id = ${tenantId}::uuid
      AND ms.partida_id = ANY(${partidaIds}::uuid[])
      AND ms.tipo = 'INGRESO_COMPRA'
  `;
  return rows.map((r) => ({ partidaId: r.partida_id, numeroValeAdquisicion: r.numero_vale_adquisicion, numeroAsiento: r.numero_asiento }));
}

/** Reads `+ 1` rows to detect overflow; uses `jsonb_exists` instead of `?` to avoid template placeholder ambiguity and omits `ip`/`contexto`. */
export async function readAuditoriaCosto(tx: Prisma.TransactionClient, tenantId: string, partidaIds: string[]): Promise<AuditoriaCostoCruda[]> {
  const rows = await tx.$queryRaw<
    {
      id: string;
      partida_id: string;
      valor_anterior: unknown;
      valor_nuevo: unknown;
      motivo: string | null;
      ocurrido_en: Date;
      nombre: string;
      apellido: string;
    }[]
  >`
    SELECT a.id, a.entidad_id AS partida_id, a.valor_anterior, a.valor_nuevo, a.motivo, a.ocurrido_en, u.nombre, u.apellido
    FROM unnest(${partidaIds}::uuid[]) AS p(id)
    CROSS JOIN LATERAL (
      SELECT ra.id, ra.entidad_id, ra.usuario_id, ra.valor_anterior, ra.valor_nuevo, ra.motivo, ra.ocurrido_en
      FROM fsj.registro_auditoria ra
      WHERE ra.tenant_id = ${tenantId}::uuid
        AND ra.entidad = 'partida'
        AND ra.entidad_id = p.id
        AND ra.accion = 'MODIFICAR'
        AND (jsonb_exists(ra.valor_nuevo, 'costoUnitario') OR jsonb_exists(ra.valor_anterior, 'costoUnitario'))
      ORDER BY ra.ocurrido_en DESC, ra.id DESC
      LIMIT ${CORRECCIONES_POR_PARTIDA_MAX + 1}::int
    ) a
    JOIN fsj.usuario u ON u.tenant_id = ${tenantId}::uuid AND u.id = a.usuario_id
    ORDER BY a.entidad_id, a.ocurrido_en DESC, a.id DESC
  `;
  return rows.map((r) => ({
    id: r.id,
    partidaId: r.partida_id,
    valorAnterior: r.valor_anterior,
    valorNuevo: r.valor_nuevo,
    motivo: r.motivo,
    ocurridoEn: r.ocurrido_en,
    usuarioNombre: r.nombre,
    usuarioApellido: r.apellido,
  }));
}

export async function getTrayectoriaProveedorCruda(
  tx: Prisma.TransactionClient,
  tenantId: string,
  proveedorId: string,
  page: number,
  pageSize: number,
  bloques: BloquesTrayectoriaProveedor,
  drogaIdsSolicitados: readonly string[] = [],
): Promise<TrayectoriaProveedorCruda | null> {
  const proveedor = await readProveedor(tx, tenantId, proveedorId);
  if (!proveedor) return null;

  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { zonaHoraria: true } });
  const jornada = await readJornadaActual(tx, tenantId);
  const diasAlerta = await readDiasAlerta(tx, tenantId);
  const resumen = await readResumen(tx, tenantId, proveedorId, jornada, diasAlerta);
  const totales = bloques.costos ? await readTotalesCosto(tx, tenantId, proveedorId) : null;

  // Requested drogaIds are untrusted; only the proveedor's own drogas are applied, leaving resumen proveedor-wide.
  const drogasDisponibles = resumen.partidas === 0 ? [] : await readDrogasDisponibles(tx, tenantId, proveedorId);
  const drogaIds = filtrarDrogasDelProveedor(drogaIdsSolicitados, drogasDisponibles);
  const totalFiltrado = drogaIds.length === 0 ? resumen.partidas : await countPartidasFiltradas(tx, tenantId, proveedorId, drogaIds);
  const paginacion = calcularPaginacion(totalFiltrado, page, pageSize);

  const partidas = totalFiltrado === 0 ? [] : await readPartidasPagina(tx, tenantId, proveedorId, paginacion.page, pageSize, bloques.costos, drogaIds);
  const partidaIds = partidas.map((p) => p.id);
  const controladasIds = partidas.filter((p) => p.esControlada).map((p) => p.id);

  const movimientos = partidaIds.length > 0 ? await readMovimientos(tx, tenantId, partidaIds) : [];
  const usuarioIds = [...new Set(movimientos.flatMap((m) => (m.autorizadoPorId ? [m.registradoPorId, m.autorizadoPorId] : [m.registradoPorId])))];
  const usuarios = await readUsuarios(tx, tenantId, usuarioIds);
  const preparaciones = bloques.preparaciones && partidaIds.length > 0 ? await readPreparaciones(tx, tenantId, partidaIds) : [];
  const contralor = bloques.contralor && controladasIds.length > 0 ? await readContralor(tx, tenantId, controladasIds) : [];
  const auditoria = bloques.correcciones && partidaIds.length > 0 ? await readAuditoriaCosto(tx, tenantId, partidaIds) : [];

  return {
    proveedor,
    zonaHoraria: tenant.zonaHoraria,
    jornada,
    diasAlerta,
    resumen,
    totales,
    drogasDisponibles,
    drogaIds,
    totalFiltrado,
    page: paginacion.page,
    partidas,
    movimientos,
    usuarios,
    preparaciones,
    contralor,
    auditoria,
  };
}
