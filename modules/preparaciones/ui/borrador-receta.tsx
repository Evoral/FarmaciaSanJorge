"use client";

/** Shares the receta edit draft with its fichas via Context because the parent page is a Server Component. */
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Pencil } from "lucide-react";
import { ToneBadge } from "@/shared/ui/status-badge";
import { RecetaForm } from "@/modules/recetas/ui/receta-form/receta-form";
import type { RecetaFormInicial, RecetaFormProps } from "@/modules/recetas/ui/receta-form/receta-form";
import type { BorradorReceta, ItemRecetaBorrador } from "@/modules/recetas/ui/receta-form/receta-form-estado";
import { itemsListosParaPresupuesto } from "@/modules/recetas/domain/presupuesto";
import type { FichaPrevista } from "../application/previsualizar-fichas";
import { previsualizarFichasAction } from "./actions";
import type { VistaPreviaFichasState } from "./action-state";

const DEBOUNCE_MS = 600;

export type VistaPreviaFicha =
  | { estado: "incompleto" }
  | { estado: "calculando" }
  | { estado: "lista"; ficha: FichaPrevista; actualizando: boolean };

export interface BorradorRecetaContexto {
  borrador: BorradorReceta;
  vistaPrevia: (indice: number) => VistaPreviaFicha;
}

const BorradorContext = createContext<BorradorRecetaContexto | null>(null);
const PublicarContext = createContext<((borrador: BorradorReceta) => void) | null>(null);
const EdicionAbiertaContext = createContext<{ abierta: boolean; setAbierta: (abierta: boolean) => void } | null>(null);

export function useBorradorReceta(): BorradorRecetaContexto | null {
  return useContext(BorradorContext);
}

function claveDe(item: ItemRecetaBorrador, indice: number): string {
  return item.id ?? `nuevo-${indice}`;
}

function esListo(item: ItemRecetaBorrador): boolean {
  return itemsListosParaPresupuesto([item]);
}

interface PedidoItem {
  clave: string;
  item: ItemRecetaBorrador;
}

export function BorradorRecetaProvider({ children }: { children: ReactNode }) {
  const [borrador, setBorrador] = useState<BorradorReceta | null>(null);
  const [previas, setPrevias] = useState<Record<string, { json: string; ficha: FichaPrevista }>>({});
  const ultimaSolicitud = useRef(0);
  const [abierta, setAbierta] = useState(false);
  const edicion = useMemo(() => ({ abierta, setAbierta }), [abierta]);

  const pedidoJson = useMemo(() => {
    if (!borrador?.sinGuardar) return JSON.stringify([]);
    const pedido: PedidoItem[] = borrador.items.flatMap((item, indice) =>
      (!item.id || borrador.itemsModificados.includes(item.id)) && esListo(item) ? [{ clave: claveDe(item, indice), item }] : [],
    );
    return JSON.stringify(pedido);
  }, [borrador]);

  const calcular = useCallback(async (json: string) => {
    const solicitud = ++ultimaSolicitud.current;
    const pedido = JSON.parse(json) as PedidoItem[];
    let respuesta: VistaPreviaFichasState;
    try {
      respuesta = await previsualizarFichasAction(JSON.stringify(pedido.map((p) => p.item)));
    } catch {
      respuesta = { status: "error", message: "No se pudo calcular la vista previa de la ficha técnica." };
    }
    // A newer request was sent meanwhile: this answer is stale.
    if (solicitud !== ultimaSolicitud.current) return;
    setPrevias((anteriores) => {
      const siguientes = { ...anteriores };
      pedido.forEach((p, i) => {
        const ficha: FichaPrevista =
          respuesta.status === "success"
            ? (respuesta.fichas[i] ?? { ok: false, mensaje: "No se pudo calcular la vista previa de la ficha técnica." })
            : { ok: false, mensaje: respuesta.message };
        siguientes[p.clave] = { json: JSON.stringify(p.item), ficha };
      });
      return siguientes;
    });
  }, []);

  useEffect(() => {
    if (pedidoJson === "[]") {
      // Invalidate any request still in flight: its ítems are no longer the form's.
      ultimaSolicitud.current++;
      return;
    }
    const timer = setTimeout(() => void calcular(pedidoJson), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [pedidoJson, calcular]);

  const contexto = useMemo<BorradorRecetaContexto | null>(() => {
    if (!borrador) return null;
    return {
      borrador,
      vistaPrevia: (indice) => {
        const item = borrador.items[indice];
        if (!item || !esListo(item)) return { estado: "incompleto" };
        const previa = previas[claveDe(item, indice)];
        if (!previa) return { estado: "calculando" };
        return { estado: "lista", ficha: previa.ficha, actualizando: previa.json !== JSON.stringify(item) };
      },
    };
  }, [borrador, previas]);

  return (
    <PublicarContext.Provider value={setBorrador}>
      <BorradorContext.Provider value={contexto}>
        <EdicionAbiertaContext.Provider value={edicion}>{children}</EdicionAbiertaContext.Provider>
      </BorradorContext.Provider>
    </PublicarContext.Provider>
  );
}

export interface RecetaFormTomaProps {
  recetaId: string;
  unidades: RecetaFormProps["unidades"];
  inicial: RecetaFormInicial;
  volverA: string;
}

export function RecetaFormToma({ recetaId, unidades, inicial, volverA }: RecetaFormTomaProps) {
  const publicar = useContext(PublicarContext);
  return <RecetaForm mode="editar" unidades={unidades} disabled={false} recetaId={recetaId} inicial={inicial} volverA={volverA} encabezadoFijo onBorradorChange={publicar ?? undefined} />;
}

/** Closed by default; keeps `children` mounted while closed so an unsaved draft survives. */
export function EdicionRecetaDesplegable({ children }: { children: ReactNode }) {
  const edicion = useContext(EdicionAbiertaContext);
  const [abiertaLocal, setAbiertaLocal] = useState(false);
  const abierta = edicion?.abierta ?? abiertaLocal;
  const setAbierta = edicion?.setAbierta ?? setAbiertaLocal;
  const sinGuardar = useBorradorReceta()?.borrador.sinGuardar ?? false;
  const contenidoId = useId();

  return (
    <section aria-label="Editar receta">
      <button
        type="button"
        aria-expanded={abierta}
        aria-controls={contenidoId}
        onClick={() => setAbierta(!abierta)}
        className="panel flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-zinc-50"
      >
        <ChevronRight aria-hidden className={`size-4 shrink-0 text-zinc-500 transition-transform duration-(--duration-base) ease-(--ease-out-expo) ${abierta ? "rotate-90" : ""}`} />
        <Pencil aria-hidden className="size-4 shrink-0 text-zinc-500" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-zinc-900">Editar receta / agregar ítem</span>
          <span className="block text-xs text-zinc-500">Solo para corregir la receta: las fichas técnicas se regeneran al guardar.</span>
        </span>
        {sinGuardar ? <ToneBadge tone="warn">Cambios sin guardar</ToneBadge> : null}
      </button>
      <div id={contenidoId} hidden={!abierta} className="mt-4">
        {children}
      </div>
    </section>
  );
}

export function SoloConEdicionCerrada({ children }: { children: ReactNode }) {
  const edicion = useContext(EdicionAbiertaContext);
  return edicion?.abierta ? null : <>{children}</>;
}
