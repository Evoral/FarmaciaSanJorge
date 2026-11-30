"use server";

import { revalidatePath } from "next/cache";
import { anularAsiento } from "@/modules/libro/application/anular-asiento";
import { rectificarAsiento } from "@/modules/libro/application/rectificar-asiento";
import { reanclarLibro } from "@/modules/libro/application/reanclar-libro";
import { configurarNumeracionLibro } from "@/modules/libro/application/configurar-numeracion-libro";
import { invalidarResumenIntegridad } from "@/modules/libro/application/resumen-integridad";
import { StepUpRequiredError } from "@/shared/errors";
import { actionError } from "@/shared/ui/action-error";
import type { LibroActionState } from "./action-state";

export async function anularAsientoAction(_prevState: LibroActionState, formData: FormData): Promise<LibroActionState> {
  const asientoId = String(formData.get("asientoId") ?? "");
  try {
    const resultado = await anularAsiento({
      asientoId,
      motivo: String(formData.get("motivo") ?? ""),
      dtUsuarioId: String(formData.get("dtUsuarioId") ?? ""),
      dtPassword: String(formData.get("dtPassword") ?? ""),
    });
    revalidatePath(`/libro/${asientoId}`);
    revalidatePath("/libro");
    return { status: "success", message: `Asiento Nº ${resultado.numeroCorrelativo} anulado.` };
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      return { status: "reauth-required" };
    }
    return actionError(error, "No se pudo anular el asiento.");
  }
}

export async function rectificarAsientoAction(_prevState: LibroActionState, formData: FormData): Promise<LibroActionState> {
  const asientoOriginalId = String(formData.get("asientoOriginalId") ?? "");
  try {
    const resultado = await rectificarAsiento({
      asientoOriginalId,
      motivo: String(formData.get("motivo") ?? ""),
      dtUsuarioId: String(formData.get("dtUsuarioId") ?? ""),
      dtPassword: String(formData.get("dtPassword") ?? ""),
    });
    revalidatePath(`/libro/${asientoOriginalId}`);
    revalidatePath(`/libro/${resultado.id}`);
    revalidatePath("/libro");
    return { status: "success", message: `Asiento rectificativo Nº ${resultado.numeroCorrelativo} generado.` };
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      return { status: "reauth-required" };
    }
    return actionError(error, "No se pudo generar el asiento rectificativo.");
  }
}

export async function reanclarLibroAction(_prevState: LibroActionState, formData: FormData): Promise<LibroActionState> {
  try {
    const resultado = await reanclarLibro({
      libroId: String(formData.get("libroId") ?? ""),
      motivo: String(formData.get("motivo") ?? ""),
    });
    invalidarResumenIntegridad();
    revalidatePath("/libro/integridad");
    return { status: "success", message: `Cadena reanclada: el asiento Nº ${resultado.numeroEsperado} queda registrado como faltante y la verificación sigue desde el Nº ${resultado.desdeNumero}.` };
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      return { status: "reauth-required" };
    }
    return actionError(error, "No se pudo reanclar la cadena.");
  }
}

export async function configurarNumeracionLibroAction(_prevState: LibroActionState, formData: FormData): Promise<LibroActionState> {
  try {
    const resultado = await configurarNumeracionLibro({
      libroId: String(formData.get("libroId") ?? ""),
      numeroInicial: String(formData.get("numeroInicial") ?? ""),
    });
    invalidarResumenIntegridad();
    revalidatePath("/libro", "layout");
    revalidatePath("/cierres");
    const renumerados =
      resultado.asientosRenumerados === 0
        ? ""
        : ` ${resultado.asientosRenumerados === 1 ? "El asiento ya registrado se renumeró" : `Los ${resultado.asientosRenumerados} asientos ya registrados se renumeraron`}.`;
    return { status: "success", message: `${resultado.libro}: el primer asiento es ahora el Nº ${resultado.numeroInicial}.${renumerados}` };
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      return { status: "reauth-required" };
    }
    return actionError(error, "No se pudo cambiar la numeración del libro.");
  }
}
