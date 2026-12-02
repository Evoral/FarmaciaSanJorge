import { dec, Decimal } from "@/shared/decimal";
import { interpretarNumero } from "@/shared/decimal/numero-ingresado";
import { normalizarTexto } from "@/modules/drogas/domain/normalizar";
import type { listDrogasParaMatchingEnTx } from "@/modules/drogas/application/list-drogas-para-matching";
import type { CeldaCruda } from "@/shared/xlsx/libro-hojas";
import { fechaFinDeMes } from "@/shared/time/vencimiento-lote";
import { MENSAJE_RELEVAMIENTO_UI_REQUERIDO } from "../domain/existencia-inicial";
import { parsearActividadOValor, POTENCIA_MAXIMA } from "../domain/partida";
import { parsearFechaExcel, type ColumnasPlanillaExcel } from "../domain/planilla-excel";
import type {
  listProveedoresActivos,
  listUnidadesActivas,
  UpsertFilaRelevamientoInput,
} from "../infrastructure/relevamiento-fila-repository";
import type { CeldaNoReconocida } from "./importar-planilla-excel";

type DrogaMatching = Awaited<ReturnType<typeof listDrogasParaMatchingEnTx>>[number];
type UnidadActiva = Awaited<ReturnType<typeof listUnidadesActivas>>[number];
type ProveedorActivo = Awaited<ReturnType<typeof listProveedoresActivos>>[number];

export interface LeerFilaPlanillaParams {
  filaExcel: number;
  celdas: readonly CeldaCruda[];
  columnas: ColumnasPlanillaExcel;
  drogas: readonly DrogaMatching[];
  unidades: readonly UnidadActiva[];
  proveedores: readonly ProveedorActivo[];
  tenantId: string;
  creadoPorId: string;
}

export function leerFilaPlanilla({
  filaExcel,
  celdas,
  columnas: {
    colDroga,
    colLote,
    colVencimiento,
    colCantidad,
    colUnidad,
    colPotencia,
    colActividad,
    colCosto,
    colProveedor,
  },
  drogas,
  unidades,
  proveedores,
  tenantId,
  creadoPorId,
}: LeerFilaPlanillaParams): {
  fila: UpsertFilaRelevamientoInput | null;
  noReconocidos: CeldaNoReconocida[];
} {
  const noReconocidos: CeldaNoReconocida[] = [];

  const rawDroga = celdas[colDroga];
  const textoDrogaLeido = rawDroga !== null && rawDroga !== undefined ? String(rawDroga).trim() : "";
  let drogaId: string | null = null;
  let textoDroga: string | null = null;
  let drogaMatch: (typeof drogas)[number] | null = null;

  if (textoDrogaLeido.length > 0) {
    const normDroga = normalizarTexto(textoDrogaLeido);
    const matches = drogas.filter(
      (d) =>
        normalizarTexto(d.nombre) === normDroga ||
        d.sinonimos.some((s) => normalizarTexto(s) === normDroga),
    );
    if (matches.length === 1) {
      drogaMatch = matches[0]!;
      drogaId = drogaMatch.id;
    } else if (matches.length === 0) {
      textoDroga = textoDrogaLeido;
      noReconocidos.push({
        fila: filaExcel,
        columna: "Droga",
        valor: textoDrogaLeido,
        motivo: "Droga no encontrada en el catálogo",
      });
    } else {
      textoDroga = textoDrogaLeido;
      noReconocidos.push({
        fila: filaExcel,
        columna: "Droga",
        valor: textoDrogaLeido,
        motivo: `Múltiples drogas coinciden (${matches.map((m) => m.nombre).join(", ")})`,
      });
    }
  } else {
    noReconocidos.push({
      fila: filaExcel,
      columna: "Droga",
      valor: "",
      motivo: "Celda de droga vacía",
    });
  }

  const rawLote = colLote >= 0 ? celdas[colLote] : null;
  const lote = rawLote !== null && rawLote !== undefined ? String(rawLote).trim() || null : null;

  const rawVenc = colVencimiento >= 0 ? celdas[colVencimiento] : null;
  let fechaVencimiento: Date | null = null;
  if (rawVenc !== null && rawVenc !== undefined) {
    const textoVenc = typeof rawVenc === "string" ? rawVenc.trim() : String(rawVenc);
    if (textoVenc !== "") {
      const parsed = parsearFechaExcel(rawVenc);
      if (parsed.ok) {
        // A lot's vencimiento has month precision: stored as that month's last day (shared/time/vencimiento-lote.ts).
        fechaVencimiento = fechaFinDeMes(parsed.date);
      } else {
        noReconocidos.push({
          fila: filaExcel,
          columna: "Vencimiento",
          valor: textoVenc,
          motivo: "Fecha no válida (usar mm/aaaa)",
        });
      }
    }
  }

  const rawCantidad = celdas[colCantidad];
  let cantidad: Decimal | null = null;
  if (rawCantidad !== null && rawCantidad !== undefined) {
    if (typeof rawCantidad === "number") {
      if (Number.isFinite(rawCantidad) && new Decimal(String(rawCantidad)).gt(0)) {
        cantidad = new Decimal(String(rawCantidad));
      } else {
        noReconocidos.push({
          fila: filaExcel,
          columna: "Cantidad",
          valor: String(rawCantidad),
          motivo: "La cantidad debe ser mayor a 0",
        });
      }
    } else if (typeof rawCantidad === "string") {
      const textoCantidad = rawCantidad.trim();
      if (textoCantidad !== "") {
        const num = interpretarNumero(textoCantidad);
        if (num.ok && dec(num.valor).gt(0)) {
          cantidad = dec(num.valor);
        } else {
          noReconocidos.push({
            fila: filaExcel,
            columna: "Cantidad",
            valor: textoCantidad,
            motivo: num.ok ? "La cantidad debe ser mayor a 0" : num.mensaje,
          });
        }
      } else {
        noReconocidos.push({
          fila: filaExcel,
          columna: "Cantidad",
          valor: "",
          motivo: "Cantidad vacía",
        });
      }
    } else {
      noReconocidos.push({
        fila: filaExcel,
        columna: "Cantidad",
        valor: String(rawCantidad),
        motivo: "Cantidad inválida",
      });
    }
  } else {
    noReconocidos.push({
      fila: filaExcel,
      columna: "Cantidad",
      valor: "",
      motivo: "Cantidad vacía",
    });
  }

  const rawUnidad = colUnidad >= 0 ? celdas[colUnidad] : null;
  let unidadMedidaId: string | null = null;
  if (rawUnidad !== null && rawUnidad !== undefined) {
    const textoUnidad = String(rawUnidad).trim();
    if (textoUnidad !== "") {
      const normUnidad = normalizarTexto(textoUnidad);
      const uMatch =
        unidades.find((u) => normalizarTexto(u.simbolo) === normUnidad) ??
        unidades.find((u) => normalizarTexto(u.codigo) === normUnidad) ??
        unidades.find((u) => normalizarTexto(u.nombre) === normUnidad);

      if (!uMatch) {
        noReconocidos.push({
          fila: filaExcel,
          columna: "Unidad",
          valor: textoUnidad,
          motivo: "Unidad no reconocida en el catálogo",
        });
      } else if (drogaMatch && uMatch.tipoMagnitud !== drogaMatch.tipoMagnitud) {
        noReconocidos.push({
          fila: filaExcel,
          columna: "Unidad",
          valor: textoUnidad,
          motivo: `La unidad «${uMatch.simbolo}» no es compatible con la magnitud de la droga (${drogaMatch.tipoMagnitud})`,
        });
      } else {
        unidadMedidaId = uMatch.id;
      }
    }
  }

  const rawPotencia = colPotencia >= 0 ? celdas[colPotencia] : null;
  let potenciaDeclarada: Decimal | null = null;
  if (rawPotencia !== null && rawPotencia !== undefined) {
    if (typeof rawPotencia === "number") {
      if (
        Number.isFinite(rawPotencia) &&
        new Decimal(String(rawPotencia)).gte(0) &&
        new Decimal(String(rawPotencia)).lte(POTENCIA_MAXIMA)
      ) {
        potenciaDeclarada = new Decimal(String(rawPotencia));
      } else {
        noReconocidos.push({
          fila: filaExcel,
          columna: "Potencia",
          valor: String(rawPotencia),
          motivo: `La potencia debe estar entre 0 y ${POTENCIA_MAXIMA}`,
        });
      }
    } else if (typeof rawPotencia === "string") {
      const textoPotencia = rawPotencia.trim();
      if (textoPotencia !== "") {
        const num = interpretarNumero(textoPotencia);
        if (num.ok && dec(num.valor).gte(0) && dec(num.valor).lte(POTENCIA_MAXIMA)) {
          potenciaDeclarada = dec(num.valor);
        } else {
          noReconocidos.push({
            fila: filaExcel,
            columna: "Potencia",
            valor: textoPotencia,
            motivo: num.ok ? `La potencia debe estar entre 0 y ${POTENCIA_MAXIMA}` : num.mensaje,
          });
        }
      }
    } else {
      noReconocidos.push({
        fila: filaExcel,
        columna: "Potencia",
        valor: String(rawPotencia),
        motivo: "Potencia inválida",
      });
    }
  }

  const rawActividad = colActividad >= 0 ? celdas[colActividad] : null;
  let actividadDeclarada: Decimal | null = null;
  if (rawActividad !== null && rawActividad !== undefined) {
    const textoActividad =
      typeof rawActividad === "number"
        ? Number.isFinite(rawActividad)
          ? String(rawActividad)
          : ""
        : typeof rawActividad === "string"
          ? rawActividad.trim()
          : "";
    if (textoActividad !== "") {
      const parsed = parsearActividadOValor(textoActividad);
      if (!parsed.ok) {
        noReconocidos.push({
          fila: filaExcel,
          columna: "U.I./g",
          valor: textoActividad,
          motivo: parsed.mensaje,
        });
      } else if (potenciaDeclarada !== null) {
        noReconocidos.push({
          fila: filaExcel,
          columna: "U.I./g",
          valor: textoActividad,
          motivo: "No puede tener Potencia y U.I./g al mismo tiempo",
        });
      } else if (drogaMatch && !drogaMatch.seDosificaEnUi) {
        noReconocidos.push({
          fila: filaExcel,
          columna: "U.I./g",
          valor: textoActividad,
          motivo: "Esta droga no se dosifica en U.I.",
        });
      } else {
        actividadDeclarada = parsed.uiPorGramo;
      }
    } else if (typeof rawActividad !== "string") {
      noReconocidos.push({
        fila: filaExcel,
        columna: "U.I./g",
        valor: String(rawActividad),
        motivo: "Actividad inválida",
      });
    }
  }

  if (drogaMatch && drogaMatch.seDosificaEnUi && potenciaDeclarada === null && actividadDeclarada === null) {
    noReconocidos.push({
      fila: filaExcel,
      columna: "U.I./g",
      valor: "",
      motivo: MENSAJE_RELEVAMIENTO_UI_REQUERIDO,
    });
  }

  const rawCosto = colCosto >= 0 ? celdas[colCosto] : null;
  let costoUnitario: Decimal | null = null;
  if (rawCosto !== null && rawCosto !== undefined) {
    if (typeof rawCosto === "number") {
      if (Number.isFinite(rawCosto) && new Decimal(String(rawCosto)).gte(0)) {
        costoUnitario = new Decimal(String(rawCosto));
      } else {
        noReconocidos.push({
          fila: filaExcel,
          columna: "Costo",
          valor: String(rawCosto),
          motivo: "El costo debe ser mayor o igual a 0",
        });
      }
    } else if (typeof rawCosto === "string") {
      const textoCosto = rawCosto.trim().replace(/^\s*\$\s*/, "");
      if (textoCosto !== "") {
        const num = interpretarNumero(textoCosto);
        if (num.ok && dec(num.valor).gte(0)) {
          costoUnitario = dec(num.valor);
        } else {
          noReconocidos.push({
            fila: filaExcel,
            columna: "Costo",
            valor: textoCosto,
            motivo: num.ok ? "El costo debe ser mayor o igual a 0" : num.mensaje,
          });
        }
      }
    } else {
      noReconocidos.push({
        fila: filaExcel,
        columna: "Costo",
        valor: String(rawCosto),
        motivo: "Costo inválido",
      });
    }
  }

  const rawProveedor = colProveedor >= 0 ? celdas[colProveedor] : null;
  let proveedorId: string | null = null;
  if (rawProveedor !== null && rawProveedor !== undefined) {
    const textoProveedor = String(rawProveedor).trim();
    if (textoProveedor !== "") {
      const cuitLimpio = textoProveedor.replace(/\D/g, "");
      const normProv = normalizarTexto(textoProveedor);
      const provMatch = proveedores.find(
        (p) =>
          (cuitLimpio.length === 11 && p.cuit === cuitLimpio) ||
          normalizarTexto(p.razonSocial) === normProv,
      );
      if (provMatch) {
        proveedorId = provMatch.id;
      } else {
        noReconocidos.push({
          fila: filaExcel,
          columna: "Proveedor",
          valor: textoProveedor,
          motivo: "Proveedor no encontrado por razón social ni CUIT",
        });
      }
    }
  }

  return {
    fila: {
      id: crypto.randomUUID(),
      tenantId,
      drogaId,
      lote,
      fechaVencimiento,
      cantidad,
      unidadMedidaId,
      potenciaDeclarada,
      actividadDeclarada,
      costoUnitario,
      proveedorId,
      textoDroga,
      creadoPorId,
    },
    noReconocidos,
  };
}
