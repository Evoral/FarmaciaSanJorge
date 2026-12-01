"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormSubmit } from "@/shared/ui/use-form-submit";
import { guardarBorradorPesadaAction, guardarExcipienteBorradorAction, guardarInsumosBorradorAction } from "../actions";
import { IDLE_STATE } from "../action-state";
import { CLAVE_EXCIPIENTE, CLAVE_INSUMOS, type EstadoGuardado, type FilaInsumo } from "./pesaje-contexto";

export function BorradorInsumos({
  fichaTecnicaId,
  filas,
  version,
  onEstado,
}: {
  fichaTecnicaId: string;
  filas: readonly FilaInsumo[];
  version: number;
  onEstado: (clave: string, estado: EstadoGuardado, mensaje?: string) => void;
}) {
  const [state, formAction, isPending] = useActionState(guardarInsumosBorradorAction, IDLE_STATE);
  const { onSubmit } = useFormSubmit(formAction, { estado: state, accion: "preparaciones.confirmar" });
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (version > 0) formRef.current?.requestSubmit();
  }, [version]);

  useEffect(() => {
    if (isPending) onEstado(CLAVE_INSUMOS, "guardando");
    else if (state.status === "success") onEstado(CLAVE_INSUMOS, "guardado");
    else if (state.status === "error") onEstado(CLAVE_INSUMOS, "error", state.message);
  }, [isPending, state, onEstado]);

  const aGuardar = filas.filter((f) => f.drogaId || (f.tipo === "MATERIAL" && f.cantidad.trim()));
  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} hidden>
      <input type="hidden" name="fichaTecnicaId" value={fichaTecnicaId} />
      {aGuardar.map((f) => (
        <CamposInsumo key={f.clave} fila={f} />
      ))}
    </form>
  );
}

export function CamposInsumo({ fila }: { fila: FilaInsumo }) {
  return (
    <>
      <input type="hidden" name="insumoTipo" value={fila.tipo} />
      <input type="hidden" name="insumoDrogaId" value={fila.drogaId ?? ""} />
      <input type="hidden" name="insumoCantidad" value={fila.cantidad} />
    </>
  );
}

export function BorradorExcipiente({
  fichaTecnicaId,
  drogaId,
  cantidad,
  porUnidad,
  version,
  onEstado,
}: {
  fichaTecnicaId: string;
  drogaId: string | null;
  cantidad: string;
  porUnidad: boolean;
  version: number;
  onEstado: (clave: string, estado: EstadoGuardado, mensaje?: string) => void;
}) {
  const [state, formAction, isPending] = useActionState(guardarExcipienteBorradorAction, IDLE_STATE);
  const { onSubmit } = useFormSubmit(formAction, { estado: state, accion: "preparaciones.confirmar" });
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (version > 0) formRef.current?.requestSubmit();
  }, [version]);

  useEffect(() => {
    if (isPending) onEstado(CLAVE_EXCIPIENTE, "guardando");
    else if (state.status === "success") onEstado(CLAVE_EXCIPIENTE, "guardado");
    else if (state.status === "error") onEstado(CLAVE_EXCIPIENTE, "error", state.message);
  }, [isPending, state, onEstado]);

  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} hidden>
      <input type="hidden" name="fichaTecnicaId" value={fichaTecnicaId} />
      <input type="hidden" name="excipienteDrogaId" value={drogaId ?? ""} />
      <input type="hidden" name="excipienteCantidad" value={drogaId ? cantidad : ""} />
      {porUnidad ? <input type="hidden" name="excipientePorUnidad" value="on" /> : null}
    </form>
  );
}

export function BorradorLinea({
  lineaId,
  partidaIds,
  cantidadReal,
  cantidadManual,
  motivo,
  version,
  onEstado,
}: {
  lineaId: string;
  partidaIds: readonly string[];
  cantidadReal: string;
  cantidadManual: string;
  motivo: string;
  version: number;
  onEstado: (lineaId: string, estado: EstadoGuardado, mensaje?: string) => void;
}) {
  const [state, formAction, isPending] = useActionState(guardarBorradorPesadaAction, IDLE_STATE);
  const { onSubmit } = useFormSubmit(formAction, { estado: state, accion: "preparaciones.confirmar" });
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (version > 0) formRef.current?.requestSubmit();
  }, [version]);

  useEffect(() => {
    if (isPending) onEstado(lineaId, "guardando");
    else if (state.status === "success") onEstado(lineaId, "guardado");
    else if (state.status === "error") onEstado(lineaId, "error", state.message);
  }, [isPending, state, lineaId, onEstado]);

  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} hidden>
      <input type="hidden" name="lineaPesajeId" value={lineaId} />
      {partidaIds.map((id) => (
        <input key={id} type="hidden" name="partidaIds" value={id} />
      ))}
      <input type="hidden" name="cantidadReal" value={cantidadReal} />
      <input type="hidden" name="cantidadManual" value={cantidadManual} />
      <input type="hidden" name="motivoAperturaAdicional" value={motivo} />
    </form>
  );
}
