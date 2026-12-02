/**
 * Shared by saved ficha generation and in-memory presupuesto (`openspec/specs/presupuesto-receta/spec.md`),
 * so both always agree on the lines. Runs inside the caller's transaction.
 */
import type { Prisma } from "@/generated/prisma/client";
import { calcularFichaTecnica, FichaTecnicaValidationError } from "../domain/calcular-ficha-tecnica";
import type { ComponenteInput, FormaFarmaceutica, ItemRecetaInput, LineaPesajeCalculada, ModoExpresion, TipoMagnitud, UnidadMedidaRef } from "../domain/calcular-ficha-tecnica";
import { FichaNoGenerableError, esCodigoFichaNoGenerable } from "../domain/ficha-no-generable";
import { mensajeParaCodigoValidacion } from "../domain/mensajes-validacion";
import { getDrogasParaBorrador, getParametrosPesaje, getSinonimosParaBorrador, getUnidadesBase, getUnidadesParaBorrador } from "../infrastructure/referencias-repository";
import type { UnidadBase } from "../infrastructure/referencias-repository";

export interface LineaFichaCalculada extends LineaPesajeCalculada {
  unidadSimbolo: string;
}

/** Checked up front so a missing base unit raises a clear error instead of a TypeError inside the calculator. */
function magnitudesRequeridas(item: ItemRecetaInput, componentes: readonly ComponenteInput[]): Set<TipoMagnitud> {
  const magnitudes = new Set<TipoMagnitud>(componentes.map((c) => c.unidadMedida.tipoMagnitud));
  if (item.unidadTotal) magnitudes.add(item.unidadTotal.tipoMagnitud);
  return magnitudes;
}

export async function calcularLineasFicha(
  tx: Prisma.TransactionClient,
  tenantId: string,
  item: ItemRecetaInput,
  componentes: ComponenteInput[],
): Promise<LineaFichaCalculada[]> {
  const unidadesBaseParciales = await getUnidadesBase(tx);
  const faltante = [...magnitudesRequeridas(item, componentes)].find((m) => !unidadesBaseParciales[m]);
  if (faltante) {
    throw new FichaNoGenerableError(
      "SIN_UNIDAD_BASE",
      `No hay una unidad de medida base configurada para la magnitud ${faltante}: pedile a un administrador que revise el catálogo de unidades antes de generar la ficha.`,
    );
  }
  // Safe: every referenced magnitud was verified above; unreferenced ones may be absent.
  const unidadesBase = unidadesBaseParciales as Record<TipoMagnitud, UnidadBase>;
  const parametros = await getParametrosPesaje(tx, tenantId);

  let lineas: LineaPesajeCalculada[];
  try {
    lineas = calcularFichaTecnica(item, componentes, parametros, unidadesBase);
  } catch (e) {
    if (e instanceof FichaTecnicaValidationError) {
      const codigo = esCodigoFichaNoGenerable(e.validationCode) ? e.validationCode : "DATOS_INVALIDOS";
      throw new FichaNoGenerableError(codigo, mensajeParaCodigoValidacion(e.validationCode));
    }
    throw e;
  }
  return lineas.map((l) => ({ ...l, unidadSimbolo: unidadesBase[l.unidadMedida.tipoMagnitud].simbolo }));
}

export interface ComponenteBorrador {
  drogaId: string;
  cantidad: string | null;
  unidadMedidaId: string;
  modoExpresion: ModoExpresion;
  /** CONCENTRACION only: denominator unit of "5 mg/mL"; null/omitted means %. */
  unidadReferenciaId?: string | null;
  /** The synonym the receta componente was picked by: the ficha shows it, like the saved one does. */
  drogaAliasId?: string | null;
}

export interface FormulaBorrador {
  formaFarmaceutica: FormaFarmaceutica;
  cantidadUnidades: number;
  fraccionDosisPorUnidad: string;
  cantidadTotal: string | null;
  unidadTotalId: string | null;
  componentes: ComponenteBorrador[];
}

const MENSAJE_REFERENCIAS_INVALIDAS = "Una o más drogas o unidades del ítem no existen o están dadas de baja.";

export async function resolverFormulaBorrador(
  tx: Prisma.TransactionClient,
  tenantId: string,
  formula: FormulaBorrador,
): Promise<{ item: ItemRecetaInput; componentes: ComponenteInput[] }> {
  const unidadIds = [
    ...formula.componentes.flatMap((c) => (c.unidadReferenciaId ? [c.unidadMedidaId, c.unidadReferenciaId] : [c.unidadMedidaId])),
    ...(formula.unidadTotalId ? [formula.unidadTotalId] : []),
  ];
  const unidades = await getUnidadesParaBorrador(tx, unidadIds);
  const drogas = await getDrogasParaBorrador(
    tx,
    tenantId,
    formula.componentes.map((c) => c.drogaId),
  );
  const sinonimos = await getSinonimosParaBorrador(
    tx,
    tenantId,
    formula.componentes.flatMap((c) => (c.drogaAliasId ? [c.drogaAliasId] : [])),
  );

  const unidad = (id: string): UnidadMedidaRef => {
    const u = unidades.get(id);
    if (!u || !u.vigente) throw new FichaNoGenerableError("DATOS_INVALIDOS", MENSAJE_REFERENCIAS_INVALIDAS);
    return u.ref;
  };

  // Draft/fórmula componentes arrive in form order, which defines their posicion.
  const componentes: ComponenteInput[] = formula.componentes.map((c, posicion) => {
    const droga = drogas.get(c.drogaId);
    if (!droga || !droga.vigente) throw new FichaNoGenerableError("DATOS_INVALIDOS", MENSAJE_REFERENCIAS_INVALIDAS);
    return {
      drogaId: c.drogaId,
      drogaNombre: (c.drogaAliasId ? sinonimos.get(c.drogaAliasId) : undefined) ?? droga.nombre,
      cantidad: c.cantidad,
      unidadMedida: unidad(c.unidadMedidaId),
      modoExpresion: c.modoExpresion,
      unidadReferencia: c.unidadReferenciaId ? unidad(c.unidadReferenciaId) : null,
      posicion,
    };
  });

  return {
    item: {
      formaFarmaceutica: formula.formaFarmaceutica,
      cantidadTotal: formula.cantidadTotal,
      unidadTotal: formula.unidadTotalId ? unidad(formula.unidadTotalId) : null,
      cantidadUnidades: formula.cantidadUnidades,
      fraccionDosisPorUnidad: formula.fraccionDosisPorUnidad,
    },
    componentes,
  };
}
