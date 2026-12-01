"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { hrefToma } from "@/modules/preparaciones/domain/toma";
import { tomarReceta } from "@/modules/preparaciones/application/tomar-receta";
import { cancelarToma } from "@/modules/preparaciones/application/cancelar-toma";
import { descartarPreparacion } from "@/modules/preparaciones/application/descartar-preparacion";
import { confirmarPreparacion } from "@/modules/preparaciones/application/confirmar-preparacion";
import type { LineaEntradaInput } from "@/modules/preparaciones/application/confirmar-preparacion";
import type { TipoVencimientoPreparado } from "@/modules/preparaciones/domain/vencimiento";
import { reservarStockPreparacion } from "@/modules/preparaciones/application/reservar-stock-preparacion";
import { liberarReservaStock } from "@/modules/preparaciones/application/liberar-reserva-stock";
import { confirmarReservasReceta } from "@/modules/preparaciones/application/confirmar-reservas-receta";
import { recalcularReservaStock } from "@/modules/preparaciones/application/recalcular-reserva-stock";
import { getRecalculoDeReserva } from "@/modules/preparaciones/application/get-recalculo-de-reserva";
import { registrarPerdidaReserva, type RegistrarPerdidaReservaInput } from "@/modules/preparaciones/application/registrar-perdida-reserva";
import { getConfirmacionDeFicha } from "@/modules/preparaciones/application/get-confirmacion-de-ficha";
import { getConfirmacionEtiquetasReceta } from "@/modules/preparaciones/application/get-confirmacion-etiquetas-receta";
import { getIncluirExcipientesParaGenerar } from "@/modules/etiqueta-tamanos/application/get-incluir-excipientes";
import { generarEtiqueta } from "@/modules/preparaciones/application/generar-etiqueta";
import { previsualizarFichas } from "@/modules/preparaciones/application/previsualizar-fichas";
import { guardarBorradorPesada } from "@/modules/preparaciones/application/guardar-borrador-pesada";
import { guardarExcipienteBorrador } from "@/modules/preparaciones/application/guardar-excipiente-borrador";
import { guardarInsumosBorrador } from "@/modules/preparaciones/application/guardar-insumos-borrador";
import type { TipoInsumo } from "@/modules/preparaciones/domain/insumo";
import { StepUpRequiredError } from "@/shared/errors";
import { conOperador } from "@/shared/auth/operador-context";
import { actionError, actionErrorMessage } from "@/shared/ui/action-error";
import type { ConfirmacionDeFichaState, ConfirmacionEtiquetasState, PreparacionActionState, VistaPreviaFichasState } from "./action-state";

export async function previsualizarFichasAction(itemsJson: string): Promise<VistaPreviaFichasState> {
  try {
    const fichas = await previsualizarFichas({ items: JSON.parse(itemsJson) });
    return { status: "success", fichas };
  } catch (error) {
    return { status: "error", message: actionErrorMessage(error, "No se pudo calcular la vista previa de la ficha técnica.") };
  }
}

/** Redirects server-side because revalidating moves the row out of Pendientes before client `onSuccess` could navigate; `redirect` throws so it stays outside `try/catch`. */
export async function tomarRecetaAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    let recetaId: string;
    try {
      recetaId = (await tomarReceta({ recetaId: String(formData.get("recetaId") ?? "") })).id;
      revalidatePath("/preparaciones");
      revalidatePath("/recetas");
    } catch (error) {
      return actionError(error, "No se pudo tomar la receta.");
    }
    redirect(hrefToma(recetaId));
  });
}

export async function cancelarTomaAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    try {
      const receta = await cancelarToma({ recetaId: String(formData.get("recetaId") ?? "") });
      revalidatePath("/preparaciones");
      revalidatePath("/recetas");
      return { status: "success", message: "Toma cancelada. La receta volvió a Pendientes.", id: receta.id };
    } catch (error) {
      return actionError(error, "No se pudo cancelar la toma.");
    }
  });
}

export async function descartarPreparacionAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    try {
      await descartarPreparacion({
        preparacionId: String(formData.get("preparacionId") ?? ""),
        motivo: String(formData.get("motivo") ?? ""),
      });
      revalidatePath("/preparaciones");
      return { status: "success", message: "Preparación descartada." };
    } catch (error) {
      return actionError(error, "No se pudo descartar la preparación.");
    }
  });
}

/** Parses per-línea FormData fields (`lineaIds`, `cantidadManual_<id>`, `motivoApertura_<id>`, `partidas_<id>`, `cantidadReal_<id>`). */
function parseEntradas(formData: FormData): LineaEntradaInput[] {
  return formData.getAll("lineaIds").map((valor) => {
    const lineaPesajeId = String(valor);
    const cantidadManualRaw = formData.get(`cantidadManual_${lineaPesajeId}`);
    const eqManualRaw = formData.get(`equivalenciaManual_${lineaPesajeId}`);
    const equivalenciaManual = eqManualRaw === "true" ? true : eqManualRaw === "false" ? false : undefined;
    const motivoRaw = formData.get(`motivoApertura_${lineaPesajeId}`);
    const partidaIds = formData.getAll(`partidas_${lineaPesajeId}`).map(String);
    const cantidadRealRaw = formData.get(`cantidadReal_${lineaPesajeId}`);
    return {
      lineaPesajeId,
      cantidadManual: cantidadManualRaw ? String(cantidadManualRaw) : undefined,
      equivalenciaManual,
      motivoAperturaAdicional: motivoRaw && String(motivoRaw).trim().length > 0 ? String(motivoRaw) : undefined,
      partidaIds: partidaIds.length > 0 ? partidaIds : undefined,
      cantidadReal: cantidadRealRaw && String(cantidadRealRaw).trim().length > 0 ? String(cantidadRealRaw).trim() : undefined,
    };
  });
}

function coFirmaPesada(formData: FormData): { dtUsuarioId?: string; dtPassword?: string } {
  const dtUsuarioId = String(formData.get("dtUsuarioId") ?? "");
  const dtPassword = String(formData.get("dtPassword") ?? "");
  return { dtUsuarioId: dtUsuarioId || undefined, dtPassword: dtPassword || undefined };
}

export async function confirmarPreparacionAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    const preparacionId = String(formData.get("preparacionId") ?? "");
    try {
      const resultado = await confirmarPreparacion({
        preparacionId,
        lineas: parseEntradas(formData),
        ...coFirmaPesada(formData),
        tipoVencimiento: (formData.get("tipoVencimiento") || undefined) as TipoVencimientoPreparado | undefined,
      });
      revalidatePath(`/preparaciones/${preparacionId}`);
      revalidatePath("/preparaciones");
      revalidatePath("/recetas");
      return { status: "success", message: `Preparación confirmada. Asiento libro recetario Nº ${resultado.numeroCorrelativo}.`, id: resultado.id };
    } catch (error) {
      if (error instanceof StepUpRequiredError) {
        return { status: "reauth-required" };
      }
      return actionError(error, "No se pudo confirmar la preparación.");
    }
  });
}

export async function getConfirmacionDeFichaAction(fichaTecnicaId: string): Promise<ConfirmacionDeFichaState> {
  try {
    return { status: "success", datos: await getConfirmacionDeFicha(fichaTecnicaId) };
  } catch (error) {
    return { status: "error", message: actionErrorMessage(error, "No se pudieron leer los datos para confirmar la preparación.") };
  }
}

export async function getConfirmacionEtiquetasAction(recetaId: string): Promise<ConfirmacionEtiquetasState> {
  try {
    const [datos, incluirExcipientes] = await Promise.all([getConfirmacionEtiquetasReceta(recetaId), getIncluirExcipientesParaGenerar()]);
    return { status: "success", datos: { ...datos, incluirExcipientes } };
  } catch (error) {
    return { status: "error", message: actionErrorMessage(error, "No se pudieron leer los ítems de la receta.") };
  }
}

export async function guardarBorradorPesadaAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    const lineaPesajeId = String(formData.get("lineaPesajeId") ?? "");
    const texto = (nombre: string) => {
      const valor = String(formData.get(nombre) ?? "").trim();
      return valor.length > 0 ? valor : undefined;
    };
    try {
      await guardarBorradorPesada({
        lineaPesajeId,
        partidaIds: formData.getAll("partidaIds").map(String),
        cantidadReal: texto("cantidadReal"),
        cantidadManual: texto("cantidadManual"),
        motivoAperturaAdicional: texto("motivoAperturaAdicional"),
      });
      return { status: "success", id: lineaPesajeId };
    } catch (error) {
      return actionError(error, "No se pudo guardar la línea.");
    }
  });
}

export async function guardarExcipienteBorradorAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    const fichaTecnicaId = String(formData.get("fichaTecnicaId") ?? "");
    const drogaId = String(formData.get("excipienteDrogaId") ?? "").trim();
    const cantidad = String(formData.get("excipienteCantidad") ?? "").trim();
    try {
      await guardarExcipienteBorrador({ fichaTecnicaId, drogaId: drogaId || null, cantidad: cantidad || undefined, porUnidad: formData.get("excipientePorUnidad") === "on" });
      return { status: "success", id: fichaTecnicaId };
    } catch (error) {
      return actionError(error, "No se pudo guardar el excipiente.");
    }
  });
}

function insumosDe(formData: FormData): { tipo: TipoInsumo; drogaId: string; cantidad: string }[] {
  const tipos = formData.getAll("insumoTipo").map(String);
  const drogas = formData.getAll("insumoDrogaId").map(String);
  const cantidades = formData.getAll("insumoCantidad").map(String);
  return tipos.map((tipo, i) => ({
    tipo: tipo as TipoInsumo,
    drogaId: (drogas[i] ?? "").trim(),
    cantidad: (cantidades[i] ?? "").trim(),
  }));
}

export async function guardarInsumosBorradorAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    const fichaTecnicaId = String(formData.get("fichaTecnicaId") ?? "");
    try {
      await guardarInsumosBorrador({
        fichaTecnicaId,
        insumos: insumosDe(formData).map((i) => ({ tipo: i.tipo, drogaId: i.drogaId || null, cantidad: i.cantidad || undefined })),
      });
      return { status: "success", id: fichaTecnicaId };
    } catch (error) {
      return actionError(error, "No se pudieron guardar los insumos.");
    }
  });
}

function excipienteDe(formData: FormData): { drogaId: string; cantidad: string; porUnidad: boolean } | undefined {
  const drogaId = String(formData.get("excipienteDrogaId") ?? "").trim();
  return drogaId ? { drogaId, cantidad: String(formData.get("excipienteCantidad") ?? ""), porUnidad: formData.get("excipientePorUnidad") === "on" } : undefined;
}

export async function reservarStockAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    try {
      const resultado = await reservarStockPreparacion({
        fichaTecnicaId: String(formData.get("fichaTecnicaId") ?? ""),
        lineas: parseEntradas(formData),
        excipiente: excipienteDe(formData),
        // Ignore rows without a chosen droga (e.g. pre-filled capsule count without material).
        insumos: insumosDe(formData).filter((i) => i.drogaId),
        ...coFirmaPesada(formData),
      });
      revalidatePath("/preparaciones");
      revalidatePath("/recetas");
      return { status: "success", message: "Ítem marcado como preparado (stock reservado). Al imprimir las etiquetas de la receta se descuenta y se registra en el libro recetario.", id: resultado.id };
    } catch (error) {
      if (error instanceof StepUpRequiredError) {
        return { status: "reauth-required" };
      }
      return actionError(error, "No se pudo reservar el stock.");
    }
  });
}

export async function getRecalculoDeReservaAction(preparacionId: string): Promise<ConfirmacionDeFichaState> {
  try {
    return { status: "success", datos: await getRecalculoDeReserva(preparacionId) };
  } catch (error) {
    return { status: "error", message: actionErrorMessage(error, "No se pudo leer la reserva.") };
  }
}

export async function recalcularReservaStockAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    try {
      const resultado = await recalcularReservaStock({ preparacionId: String(formData.get("preparacionId") ?? ""), lineas: parseEntradas(formData), ...coFirmaPesada(formData) });
      revalidatePath("/preparaciones");
      return { status: "success", message: "Reserva recalculada.", id: resultado.id };
    } catch (error) {
      if (error instanceof StepUpRequiredError) {
        return { status: "reauth-required" };
      }
      return actionError(error, "No se pudo recalcular la reserva.");
    }
  });
}

export async function registrarPerdidaReservaAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    try {
      const observacion = String(formData.get("observacion") ?? "").trim();
      const resultado = await registrarPerdidaReserva({
        preparacionId: String(formData.get("preparacionId") ?? ""),
        partidaId: String(formData.get("partidaId") ?? ""),
        cantidad: String(formData.get("cantidad") ?? ""),
        motivoAjuste: String(formData.get("motivoAjuste") ?? "") as RegistrarPerdidaReservaInput["motivoAjuste"],
        observacion: observacion || undefined,
        dtUsuarioId: String(formData.get("dtUsuarioId") ?? ""),
        dtPassword: String(formData.get("dtPassword") ?? ""),
      });
      revalidatePath("/preparaciones");
      revalidatePath("/stock");
      return {
        status: "success",
        message: resultado.reservaAlcanza
          ? "Pérdida registrada. La reserva sigue cubriendo la receta."
          : "Pérdida registrada. La reserva ya no alcanza: no queda stock suficiente de la droga.",
      };
    } catch (error) {
      if (error instanceof StepUpRequiredError) {
        return { status: "reauth-required" };
      }
      return actionError(error, "No se pudo registrar la pérdida.");
    }
  });
}

export async function liberarReservaStockAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    try {
      await liberarReservaStock(String(formData.get("preparacionId") ?? ""));
      revalidatePath("/preparaciones");
      revalidatePath("/recetas");
      return { status: "success", message: "Reserva liberada. El ítem volvió a Pendiente." };
    } catch (error) {
      if (error instanceof StepUpRequiredError) {
        return { status: "reauth-required" };
      }
      return actionError(error, "No se pudo liberar la reserva.");
    }
  });
}

const PREFIJO_TIPO_VENCIMIENTO = "tipoVencimiento_";

function tiposVencimientoPorPreparacion(formData: FormData): Record<string, TipoVencimientoPreparado> {
  const tipos: Record<string, TipoVencimientoPreparado> = {};
  for (const [clave, valor] of formData.entries()) {
    if (clave.startsWith(PREFIJO_TIPO_VENCIMIENTO) && typeof valor === "string") {
      tipos[clave.slice(PREFIJO_TIPO_VENCIMIENTO.length)] = valor as TipoVencimientoPreparado;
    }
  }
  return tipos;
}

function mensajeReservasConfirmadas(items: number, numeroCorrelativo: string): string {
  return `${items === 1 ? "Se confirmó 1 ítem" : `Se confirmaron ${items} ítems`}. Asiento libro recetario Nº ${numeroCorrelativo}.`;
}

export async function confirmarReservasRecetaAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    try {
      const incluirExcipientes = formData.has("incluirExcipientes") ? formData.get("incluirExcipientes") === "1" : undefined;
      const confirmada = await confirmarReservasReceta(String(formData.get("recetaId") ?? ""), tiposVencimientoPorPreparacion(formData), incluirExcipientes);
      revalidatePath("/preparaciones");
      revalidatePath("/recetas");
      return { status: "success", message: mensajeReservasConfirmadas(confirmada.etiquetas.length, confirmada.numeroCorrelativo) };
    } catch (error) {
      if (error instanceof StepUpRequiredError) {
        return { status: "reauth-required" };
      }
      return actionError(error, "No se pudieron confirmar los ítems de la receta.");
    }
  });
}

export async function generarEtiquetaAction(_prevState: PreparacionActionState, formData: FormData): Promise<PreparacionActionState> {
  return conOperador(formData, async (): Promise<PreparacionActionState> => {
    const preparacionId = String(formData.get("preparacionId") ?? "");
    try {
      await generarEtiqueta({ preparacionId });
      revalidatePath(`/preparaciones/${preparacionId}`);
      return { status: "success", message: "Etiqueta generada." };
    } catch (error) {
      return actionError(error, "No se pudo generar la etiqueta.");
    }
  });
}
