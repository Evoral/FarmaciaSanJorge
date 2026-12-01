"use client";

/**
 * Pesada en la ficha (openspec/specs/pesada-real/spec.md, openspec/specs/excipiente-preparacion/spec.md,
 * openspec/specs/insumos-preparacion/spec.md). Drafts auto-save; `reservarStockAction` re-validates everything under its locks.
 */
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { numeroParaInput } from "@/shared/decimal/numero-ingresado";
import type { DatosConfirmacion, LineaPantalla } from "../../application/datos-confirmacion";
import { unidadDePesada } from "../../domain/pesada-real";
import {
  cantidadRealDesdeServidor,
  cantidadRealParaServidor,
  lotesPorDefecto,
  pesadaDeLinea,
  planDeLinea,
  type PesadaDeLinea,
  type PlanDeLinea,
} from "../linea-pantalla.utils";
import type { TipoInsumo } from "../../domain/insumo";
import { BorradorExcipiente, BorradorInsumos, BorradorLinea } from "./borradores";

export type EstadoGuardado = "guardando" | "guardado" | "error";

export type DatosInsumos = NonNullable<DatosConfirmacion["insumos"]>;

export interface FilaInsumo {
  clave: string;
  tipo: TipoInsumo;
  drogaId: string | null;
  cantidad: string;
}

export interface PesajeContexto {
  datos: DatosConfirmacion;
  elegidas: Record<string, string[]>;
  reales: Record<string, string>;
  manuales: Record<string, string>;
  equivalenciaManuales: Record<string, boolean>;
  motivos: Record<string, string>;
  planes: PlanDeLinea[];
  pesadas: (PesadaDeLinea | null)[];
  guardados: Record<string, { estado: EstadoGuardado; mensaje?: string }>;
  setLotes: (lineaId: string, ids: string[]) => void;
  setReal: (lineaId: string, valor: string) => void;
  setManual: (lineaId: string, valor: string) => void;
  setEquivalenciaManual: (lineaId: string, valor: boolean) => void;
  setMotivo: (lineaId: string, valor: string) => void;
  guardar: (lineaId: string) => void;
  excipiente: {
    opciones: NonNullable<DatosConfirmacion["excipiente"]>["opciones"];
    drogaId: string | null;
    cantidad: string;
    /** `null` when its forma is not counted by units: c.s.p. only. */
    unidades: NonNullable<DatosConfirmacion["excipiente"]>["unidades"];
    porUnidad: boolean;
    setDroga: (drogaId: string | null) => void;
    setCantidad: (valor: string) => void;
    setPorUnidad: (porUnidad: boolean) => void;
  } | null;
  insumos: {
    opciones: DatosInsumos["opciones"];
    /** CAPSULA pre-fill; `null` otherwise. */
    capsulas: string | null;
    filas: FilaInsumo[];
    setDroga: (clave: string, drogaId: string | null) => void;
    setCantidad: (clave: string, valor: string) => void;
    agregar: () => void;
    quitar: (clave: string) => void;
  } | null;
}

/** Distinct from línea UUIDs in save versions/states. */
export const CLAVE_EXCIPIENTE = "excipiente";
export const CLAVE_INSUMOS = "insumos";
export const CLAVE_MATERIAL = "material";

function filasInsumoIniciales(insumos: DatosInsumos | undefined): FilaInsumo[] {
  if (!insumos) return [];
  const listada = (drogaId: string | null, tipo: TipoInsumo) =>
    drogaId && insumos.opciones.some((o) => o.id === drogaId && (tipo === "ADICIONAL" || o.clase === "MATERIAL")) ? drogaId : null;
  const material = insumos.borrador.find((b) => b.tipo === "MATERIAL");
  const adicionales = insumos.borrador.filter((b) => b.tipo === "ADICIONAL" && listada(b.drogaId, "ADICIONAL"));
  return [
    {
      clave: CLAVE_MATERIAL,
      tipo: "MATERIAL",
      drogaId: listada(material?.drogaId ?? null, "MATERIAL"),
      cantidad: material?.cantidad ? numeroParaInput(material.cantidad) : (insumos.capsulas ?? ""),
    },
    ...adicionales.map((b, i) => ({ clave: `adicional-${i}`, tipo: "ADICIONAL" as const, drogaId: b.drogaId, cantidad: numeroParaInput(b.cantidad) })),
  ];
}

export function drogasUsadasPorOtras(filas: readonly FilaInsumo[], clave: string, excipienteId: string | null): string {
  return [excipienteId, ...filas.filter((f) => f.clave !== clave).map((f) => f.drogaId)]
    .filter((id): id is string => Boolean(id))
    .sort()
    .join(",");
}

const Contexto = createContext<PesajeContexto | null>(null);

export function usePesaje(): PesajeContexto {
  const contexto = useContext(Contexto);
  if (!contexto) throw new Error("PesajeProvider missing");
  return contexto;
}

function lotesIniciales(linea: LineaPantalla, jornada: string): string[] {
  const guardadas = (linea.reserva?.partidaIds ?? []).filter((id) => linea.partidasElegibles.some((p) => p.id === id));
  return guardadas.length > 0 ? guardadas : lotesPorDefecto({ ...linea, reserva: null }, jornada);
}

export function PesajeProvider({ datos, children }: { datos: DatosConfirmacion; children: ReactNode }) {
  const [elegidas, setElegidas] = useState<Record<string, string[]>>(() => Object.fromEntries(datos.lineas.map((l) => [l.id, lotesIniciales(l, datos.jornadaActual)])));
  const [reales, setReales] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      datos.lineas.flatMap((l) =>
        l.reserva?.cantidadReal ? [[l.id, cantidadRealDesdeServidor(l.reserva.cantidadReal, unidadDePesada(l.unidad, l.unidadStock))]] : [],
      ),
    ),
  );
  const [manuales, setManuales] = useState<Record<string, string>>(() =>
    Object.fromEntries(datos.lineas.flatMap((l) => (l.reserva?.cantidadManual ? [[l.id, numeroParaInput(l.reserva.cantidadManual)]] : []))),
  );
  const [equivalenciaManuales, setEquivalenciaManuales] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(datos.lineas.map((l) => [l.id, Boolean(l.reserva?.equivalenciaManual ?? l.sinEquivalencia)])),
  );
  const [motivos, setMotivos] = useState<Record<string, string>>(() =>
    Object.fromEntries(datos.lineas.flatMap((l) => (l.reserva?.motivoAperturaAdicional ? [[l.id, l.reserva.motivoAperturaAdicional]] : []))),
  );
  const opcionesExcipiente = datos.excipiente?.opciones ?? [];
  const [excipienteId, setExcipienteId] = useState<string | null>(() => {
    const guardado = datos.excipiente?.borrador?.drogaId ?? null;
    return guardado && opcionesExcipiente.some((o) => o.id === guardado) ? guardado : null;
  });
  const [excipienteCantidad, setExcipienteCantidad] = useState(() => numeroParaInput(datos.excipiente?.borrador?.cantidad));
  const unidadesExcipiente = datos.excipiente?.unidades ?? null;
  const [excipientePorUnidad, setExcipientePorUnidad] = useState(() => unidadesExcipiente !== null && (datos.excipiente?.borrador?.porUnidad ?? false));
  const [filasInsumo, setFilasInsumo] = useState<FilaInsumo[]>(() => filasInsumoIniciales(datos.insumos));
  // New adicional rows' keys: never reused while the page lives.
  const siguienteAdicional = useRef(filasInsumo.length);
  // Bumped to save a línea: its hidden form submits after the render that carries the new values.
  const [versiones, setVersiones] = useState<Record<string, number>>({});
  const [guardados, setGuardados] = useState<Record<string, { estado: EstadoGuardado; mensaje?: string }>>({});

  const guardar = useCallback((lineaId: string) => setVersiones((prev) => ({ ...prev, [lineaId]: (prev[lineaId] ?? 0) + 1 })), []);
  const onEstado = useCallback((lineaId: string, estado: EstadoGuardado, mensaje?: string) => setGuardados((prev) => ({ ...prev, [lineaId]: { estado, mensaje } })), []);

  const planes = datos.lineas.map((linea) =>
    planDeLinea(linea, manuales[linea.id], elegidas[linea.id] ?? [], datos.jornadaActual, Boolean(equivalenciaManuales[linea.id])),
  );
  const pesadas = datos.lineas.map((linea, i) => pesadaDeLinea(linea, planes[i]!, reales[linea.id], datos, Boolean(equivalenciaManuales[linea.id])));

  const contexto: PesajeContexto = {
    datos,
    elegidas,
    reales,
    manuales,
    equivalenciaManuales,
    motivos,
    planes,
    pesadas,
    guardados,
    setLotes: (lineaId, ids) => {
      setElegidas((prev) => ({ ...prev, [lineaId]: ids }));
      guardar(lineaId);
    },
    setReal: (lineaId, valor) => setReales((prev) => ({ ...prev, [lineaId]: valor })),
    setManual: (lineaId, valor) => setManuales((prev) => ({ ...prev, [lineaId]: valor })),
    setEquivalenciaManual: (lineaId, valor) => setEquivalenciaManuales((prev) => ({ ...prev, [lineaId]: valor })),
    setMotivo: (lineaId, valor) => setMotivos((prev) => ({ ...prev, [lineaId]: valor })),
    guardar,
    excipiente: datos.excipiente
      ? {
          opciones: opcionesExcipiente,
          drogaId: excipienteId,
          cantidad: excipienteCantidad,
          unidades: unidadesExcipiente,
          porUnidad: excipientePorUnidad,
          setDroga: (drogaId) => {
            setExcipienteId(drogaId);
            guardar(CLAVE_EXCIPIENTE);
          },
          setCantidad: setExcipienteCantidad,
          setPorUnidad: (porUnidad) => {
            setExcipientePorUnidad(porUnidad);
            guardar(CLAVE_EXCIPIENTE);
          },
        }
      : null,
    insumos: datos.insumos
      ? {
          opciones: datos.insumos.opciones,
          capsulas: datos.insumos.capsulas,
          filas: filasInsumo,
          setDroga: (clave, drogaId) => {
            setFilasInsumo((prev) => prev.map((f) => (f.clave === clave ? { ...f, drogaId } : f)));
            guardar(CLAVE_INSUMOS);
          },
          setCantidad: (clave, valor) => setFilasInsumo((prev) => prev.map((f) => (f.clave === clave ? { ...f, cantidad: valor } : f))),
          agregar: () => {
            const clave = `adicional-${siguienteAdicional.current++}`;
            // Pre-filled with 1: an added insumo is usually the envase (one unit); anything else is corrected by hand.
            setFilasInsumo((prev) => [...prev, { clave, tipo: "ADICIONAL", drogaId: null, cantidad: "1" }]);
          },
          quitar: (clave) => {
            setFilasInsumo((prev) => prev.filter((f) => f.clave !== clave || f.tipo === "MATERIAL"));
            guardar(CLAVE_INSUMOS);
          },
        }
      : null,
  };

  return (
    <Contexto.Provider value={contexto}>
      {children}
      {datos.lineas.map((linea) => {
        const esManual = linea.esEnraseManual || Boolean(equivalenciaManuales[linea.id]);
        const unidadPesada = unidadDePesada(linea.unidad, linea.unidadStock);
        return (
          <BorradorLinea
            key={linea.id}
            lineaId={linea.id}
            partidaIds={elegidas[linea.id] ?? []}
            cantidadReal={esManual ? "" : cantidadRealParaServidor(reales[linea.id], unidadPesada)}
            cantidadManual={esManual ? (manuales[linea.id] ?? "") : ""}
            motivo={motivos[linea.id] ?? ""}
            version={versiones[linea.id] ?? 0}
            onEstado={onEstado}
          />
        );
      })}
      {datos.excipiente ? (
        <BorradorExcipiente
          fichaTecnicaId={datos.fichaTecnicaId}
          drogaId={excipienteId}
          cantidad={excipienteCantidad}
          porUnidad={excipientePorUnidad}
          version={versiones[CLAVE_EXCIPIENTE] ?? 0}
          onEstado={onEstado}
        />
      ) : null}
      {datos.insumos ? <BorradorInsumos fichaTecnicaId={datos.fichaTecnicaId} filas={filasInsumo} version={versiones[CLAVE_INSUMOS] ?? 0} onEstado={onEstado} /> : null}
    </Contexto.Provider>
  );
}
