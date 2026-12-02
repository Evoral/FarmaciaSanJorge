"use client";

import { useState, useRef } from "react";
import { toast } from "@/shared/ui/toast";
import { markInvalidFields } from "@/shared/ui/field-errors";
import {
  guardarFilaRelevamientoAction,
  quitarFilaRelevamientoAction,
} from "../actions";
import type { FilaPlanillaConEstado } from "../../application/get-planilla-relevamiento";

export function useFilasPlanilla({
  initialFilas,
  puedeEditar,
  abierto,
}: {
  initialFilas: FilaPlanillaConEstado[];
  puedeEditar: boolean;
  abierto: boolean;
}) {
  const [prevInitialFilas, setPrevInitialFilas] = useState(initialFilas);
  const [filas, setFilas] = useState<FilaPlanillaConEstado[]>(initialFilas);
  const filasRef = useRef<FilaPlanillaConEstado[]>(initialFilas);
  // eslint-disable-next-line react-hooks/refs
  filasRef.current = filas;

  const locallyCreatedUnsavedRef = useRef<Set<string>>(new Set());

  const dirtyRowIdsRef = useRef<Set<string>>(new Set());
  const editVersionRef = useRef<Map<string, number>>(new Map());

  const saveQueuesRef = useRef<Map<string, Promise<unknown>>>(new Map());

  const [rowErrors, setRowErrors] = useState<Map<string, string>>(new Map());

  if (initialFilas !== prevInitialFilas) {
    setPrevInitialFilas(initialFilas);
    const localMap = new Map(filas.map((f) => [f.id, f]));
    const serverMap = new Map(initialFilas.map((s) => [s.id, s]));

    // eslint-disable-next-line react-hooks/refs
    const merged: FilaPlanillaConEstado[] = initialFilas.map((serverRow) => {
      const localRow = localMap.get(serverRow.id);
      if (localRow && dirtyRowIdsRef.current.has(serverRow.id)) {
        return {
          ...serverRow,
          drogaId: localRow.drogaId,
          lote: localRow.lote,
          fechaVencimiento: localRow.fechaVencimiento,
          cantidad: localRow.cantidad,
          unidadMedidaId: localRow.unidadMedidaId,
          potenciaDeclarada: localRow.potenciaDeclarada,
          actividadDeclarada: localRow.actividadDeclarada,
          costoUnitario: localRow.costoUnitario,
          proveedorId: localRow.proveedorId,
          textoDroga: localRow.textoDroga,
          drogaNombre:
            localRow.drogaId === serverRow.drogaId
              ? serverRow.drogaNombre
              : (localRow.drogaNombre ?? serverRow.drogaNombre),
          drogaClase:
            localRow.drogaId === serverRow.drogaId
              ? serverRow.drogaClase
              : (localRow.drogaClase ?? serverRow.drogaClase),
          proveedorRazonSocial:
            localRow.proveedorId === serverRow.proveedorId
              ? serverRow.proveedorRazonSocial
              : (localRow.proveedorRazonSocial ?? serverRow.proveedorRazonSocial),
          unidadSimbolo:
            localRow.unidadMedidaId === serverRow.unidadMedidaId
              ? serverRow.unidadSimbolo
              : (localRow.unidadSimbolo ?? serverRow.unidadSimbolo),
        };
      }
      return serverRow;
    });

    for (const localRow of filas) {
      // eslint-disable-next-line react-hooks/refs
      if (!serverMap.has(localRow.id) && locallyCreatedUnsavedRef.current.has(localRow.id)) {
        merged.push(localRow);
      }
    }

    setFilas(merged);
    // eslint-disable-next-line react-hooks/refs
    filasRef.current = merged;
  }

  function handleAgregarFila() {
    if (!puedeEditar || !abierto) return;
    const newId = crypto.randomUUID();
    locallyCreatedUnsavedRef.current.add(newId);
    dirtyRowIdsRef.current.add(newId);
    editVersionRef.current.set(newId, 1);

    const nuevaFila: FilaPlanillaConEstado = {
      id: newId,
      drogaId: null,
      drogaNombre: null,
      drogaClase: null,
      drogaSeDosificaEnUi: false,
      lote: null,
      fechaVencimiento: null,
      cantidad: null,
      cantidadBase: null,
      unidadMedidaId: null,
      unidadSimbolo: null,
      unidadBaseSimbolo: null,
      potenciaDeclarada: null,
      actividadDeclarada: null,
      costoUnitario: null,
      proveedorId: null,
      proveedorRazonSocial: null,
      textoDroga: null,
      creadoPorNombre: "",
      creadoPorApellido: "",
      creadoEn: new Date(),
      actualizadoEn: new Date(),
      estado: {
        tipo: "incompleta",
        campoFaltante: "droga",
        motivo: "Falta la droga",
      },
    };
    setFilas((prev) => {
      const next = [...prev, nuevaFila];
      filasRef.current = next;
      return next;
    });
  }

  async function handleQuitarFila(id: string) {
    if (!puedeEditar || !abierto) return;

    const index = filasRef.current.findIndex((f) => f.id === id);
    if (index === -1) return;
    const filaAEliminar = filasRef.current[index]!;

    const wasLocallyCreatedUnsaved = locallyCreatedUnsavedRef.current.has(id);
    locallyCreatedUnsavedRef.current.delete(id);
    dirtyRowIdsRef.current.delete(id);

    setFilas((prev) => {
      const next = prev.filter((f) => f.id !== id);
      filasRef.current = next;
      return next;
    });

    try {
      const res = await quitarFilaRelevamientoAction({ id });
      if (res.status === "error") {
        if (wasLocallyCreatedUnsaved) {
          locallyCreatedUnsavedRef.current.add(id);
        }
        setFilas((prev) => {
          const next = [...prev];
          const insertAt = Math.min(index, next.length);
          next.splice(insertAt, 0, filaAEliminar);
          filasRef.current = next;
          return next;
        });
        setRowErrors((prev) => new Map(prev).set(id, res.message));
        toast(res.message, "error");
      }
    } catch (err) {
      if (wasLocallyCreatedUnsaved) {
        locallyCreatedUnsavedRef.current.add(id);
      }
      setFilas((prev) => {
        const next = [...prev];
        const insertAt = Math.min(index, next.length);
        next.splice(insertAt, 0, filaAEliminar);
        filasRef.current = next;
        return next;
      });
      const msg = err instanceof Error ? err.message : "No se pudo quitar la fila.";
      setRowErrors((prev) => new Map(prev).set(id, msg));
      toast(msg, "error");
    }
  }

  function updateFila(id: string, patch: Partial<FilaPlanillaConEstado>) {
    dirtyRowIdsRef.current.add(id);
    const nextVer = (editVersionRef.current.get(id) ?? 0) + 1;
    editVersionRef.current.set(id, nextVer);

    setRowErrors((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });

    setFilas((prev) => {
      const next = prev.map((f) => (f.id === id ? { ...f, ...patch } : f));
      filasRef.current = next;
      return next;
    });
  }

  function guardarFila(id: string, formEl: HTMLFormElement | null) {
    if (!puedeEditar || !abierto) return;

    const prevPromise = saveQueuesRef.current.get(id) ?? Promise.resolve();
    const nextPromise = prevPromise
      .catch(() => {})
      .then(async () => {
        const fila = filasRef.current.find((f) => f.id === id);
        if (!fila) return;

        const versionAtStart = editVersionRef.current.get(id) ?? 0;

        const res = await guardarFilaRelevamientoAction({
          id: fila.id,
          drogaId: fila.drogaId || null,
          lote: fila.lote ? fila.lote.trim() : null,
          fechaVencimiento: fila.fechaVencimiento || null,
          cantidad: fila.cantidad || null,
          unidadMedidaId: fila.unidadMedidaId || null,
          potenciaDeclarada: fila.potenciaDeclarada || null,
          actividadDeclarada: fila.actividadDeclarada || null,
          costoUnitario: fila.costoUnitario || null,
          proveedorId: fila.proveedorId || null,
          textoDroga: fila.textoDroga || null,
        });

        if (res.status === "success") {
          locallyCreatedUnsavedRef.current.delete(id);
          if (editVersionRef.current.get(id) === versionAtStart) {
            dirtyRowIdsRef.current.delete(id);
          }
          setRowErrors((prev) => {
            if (!prev.has(id)) return prev;
            const next = new Map(prev);
            next.delete(id);
            return next;
          });
        } else if (res.status === "error") {
          setRowErrors((prev) => new Map(prev).set(id, res.message));
          if (res.fields && res.fields.length > 0 && formEl) {
            markInvalidFields(formEl, res.fields);
          }
        }
      });

    saveQueuesRef.current.set(id, nextPromise);
  }

  return {
    filas,
    filasRef,
    saveQueuesRef,
    rowErrors,
    handleAgregarFila,
    handleQuitarFila,
    updateFila,
    guardarFila,
  };
}
