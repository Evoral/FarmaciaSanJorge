"use server";

/** Server Actions for `/recetas`; paciente/médico quick-creates are gated on `recetas.crear` (openspec/specs/importacion-receta-pdf/spec.md). */
import { revalidatePath } from "next/cache";
import { crearReceta, RecetaYaRegistradaError } from "@/modules/recetas/application/crear-receta";
import { leerRecetaPdf } from "@/modules/recetas/application/leer-receta-pdf";
import { leerRecetaQr } from "@/modules/recetas/application/leer-receta-qr";
import { importarReceta } from "@/modules/recetas/application/importar-receta";
import { presupuestarReceta } from "@/modules/recetas/application/presupuestar-receta";
import { generarFichasYCotizaciones } from "@/modules/recetas/application/generar-fichas-y-cotizaciones";
import { retornoDeEdicion, urlTrasEditar, urlTrasRegistrar } from "@/modules/recetas/domain/avisos-generacion";
import { editarReceta } from "@/modules/recetas/application/editar-receta";
import { anularReceta } from "@/modules/recetas/application/anular-receta";
import { marcarPagoReceta } from "@/modules/recetas/application/marcar-pago-receta";
import { listDrogasParaReceta } from "@/modules/recetas/application/list-drogas-para-receta";
import type { DrogaOpcion } from "@/modules/recetas/application/list-drogas-para-receta";
import { listPacientes } from "@/modules/pacientes/application/list-pacientes";
import { getPaciente } from "@/modules/pacientes/application/get-paciente";
import { crearPacienteDesdeReceta } from "@/modules/pacientes/application/crear-paciente-desde-receta";
import { listMedicos } from "@/modules/medicos/application/list-medicos";
import { crearMedicoDesdeReceta } from "@/modules/medicos/application/crear-medico-desde-receta";
import type { JurisdiccionMatricula } from "@/modules/medicos/domain/medico";
import { conOperador } from "@/shared/auth/operador-context";
import { actionError, actionErrorMessage } from "@/shared/ui/action-error";
import type { RecetaActionState, BuscarPersonaState, CrearPersonaRapidaState, LeerRecetaState, PresupuestoState } from "./action-state";

function fromError(error: unknown, fallback: string): RecetaActionState {
  return actionError(error, fallback);
}

// Post-commit ficha/cotización generation runs outside the receta tx so failures become notices without rolling back.
export async function crearRecetaAction(_prevState: RecetaActionState, formData: FormData): Promise<RecetaActionState> {
  return conOperador(formData, async (): Promise<RecetaActionState> => {
    let nueva: { id: string; numeroInterno: string };
    try {
      const items = JSON.parse(String(formData.get("itemsJson") ?? "[]"));
      nueva = await crearReceta({
        pacienteId: String(formData.get("pacienteId") ?? ""),
        medicoId: String(formData.get("medicoId") ?? ""),
        fechaPrescripcion: String(formData.get("fechaPrescripcion") ?? ""),
        fechaValidaDesde: String(formData.get("fechaValidaDesde") ?? "") || null,
        origen: String(formData.get("origen") ?? "PRESENCIAL") as "PRESENCIAL" | "DIGITAL_PDF" | "DIGITAL_FOTO",
        diagnosticoCodigo: String(formData.get("diagnosticoCodigo") ?? ""),
        diagnosticoDescripcion: String(formData.get("diagnosticoDescripcion") ?? ""),
        domicilioPaciente: String(formData.get("domicilioPaciente") ?? ""),
        domicilioEntrega: String(formData.get("domicilioEntrega") ?? ""),
        pagada: formData.get("pagada") === "on",
        envioId: String(formData.get("envioId") ?? "") || undefined,
        items,
      });
      revalidatePath("/recetas");
    } catch (error) {
      // Idempotent resubmit after a lost response: surface the existing receta.
      if (error instanceof RecetaYaRegistradaError) {
        nueva = error.receta;
        const avisos = await generarFichasYCotizaciones(nueva.id, { soloSiDesactualizadas: true });
        return { status: "success", message: "La receta ya estaba registrada.", id: nueva.id, numeroInterno: nueva.numeroInterno, redirigirA: urlTrasRegistrar(nueva.id, avisos) };
      }
      return fromError(error, "No se pudo crear la receta.");
    }
    const avisos = await generarFichasYCotizaciones(nueva.id, { soloSiDesactualizadas: false });
    return { status: "success", message: "Receta creada.", id: nueva.id, numeroInterno: nueva.numeroInterno, redirigirA: urlTrasRegistrar(nueva.id, avisos) };
  });
}

export async function editarRecetaAction(_prevState: RecetaActionState, formData: FormData): Promise<RecetaActionState> {
  return conOperador(formData, async (): Promise<RecetaActionState> => {
    const id = String(formData.get("id") ?? "");
    // Validated internal return path when embedded (e.g. toma workspace); invalid values are ignored.
    const volverA = retornoDeEdicion(formData.get("volverA"));
    try {
      const items = JSON.parse(String(formData.get("itemsJson") ?? "[]"));
      const itemsVersion = JSON.parse(String(formData.get("itemsVersionJson") ?? "[]"));
      await editarReceta({
        id,
        pacienteId: String(formData.get("pacienteId") ?? ""),
        medicoId: String(formData.get("medicoId") ?? ""),
        fechaPrescripcion: String(formData.get("fechaPrescripcion") ?? ""),
        fechaValidaDesde: String(formData.get("fechaValidaDesde") ?? "") || null,
        origen: String(formData.get("origen") ?? "PRESENCIAL") as "PRESENCIAL" | "DIGITAL_PDF" | "DIGITAL_FOTO",
        diagnosticoCodigo: String(formData.get("diagnosticoCodigo") ?? ""),
        diagnosticoDescripcion: String(formData.get("diagnosticoDescripcion") ?? ""),
        domicilioPaciente: String(formData.get("domicilioPaciente") ?? ""),
        domicilioEntrega: String(formData.get("domicilioEntrega") ?? ""),
        // Omitted when embedded without the payment switch (toma workspace): leaves payment unchanged.
        pagada: formData.has("pagada") ? formData.get("pagada") === "true" : undefined,
        items,
        itemsVersion,
        version: {
          pacienteId: String(formData.get("versionPacienteId") ?? ""),
          medicoId: String(formData.get("versionMedicoId") ?? ""),
          fechaPrescripcion: String(formData.get("versionFechaPrescripcion") ?? ""),
          fechaValidaDesde: String(formData.get("versionFechaValidaDesde") ?? "") || null,
          origen: String(formData.get("versionOrigen") ?? "PRESENCIAL") as "PRESENCIAL" | "DIGITAL_PDF" | "DIGITAL_FOTO",
          diagnosticoCodigo: formData.get("versionDiagnosticoCodigo") ? String(formData.get("versionDiagnosticoCodigo")) : null,
          diagnosticoDescripcion: formData.get("versionDiagnosticoDescripcion") ? String(formData.get("versionDiagnosticoDescripcion")) : null,
          domicilioPaciente: formData.get("versionDomicilioPaciente") ? String(formData.get("versionDomicilioPaciente")) : null,
          domicilioEntrega: formData.get("versionDomicilioEntrega") ? String(formData.get("versionDomicilioEntrega")) : null,
        },
      });
      revalidatePath("/recetas");
      revalidatePath(`/recetas/${id}`);
    } catch (error) {
      return fromError(error, "No se pudieron guardar los cambios.");
    }
    const avisos = await generarFichasYCotizaciones(id, { soloSiDesactualizadas: true });
    if (volverA) revalidatePath(volverA);
    return { status: "success", message: "Receta actualizada.", id, redirigirA: urlTrasEditar(id, avisos, volverA) };
  });
}

/** Debounced live presupuesto (openspec/specs/presupuesto-receta/spec.md); read-only. */
export async function presupuestarRecetaAction(itemsJson: string): Promise<PresupuestoState> {
  try {
    const presupuesto = await presupuestarReceta({ items: JSON.parse(itemsJson) });
    return { status: "success", presupuesto };
  } catch (error) {
    return { status: "error", message: actionErrorMessage(error, "No se pudo calcular el precio.") };
  }
}

export async function leerRecetaPdfAction(_prevState: LeerRecetaState, formData: FormData): Promise<LeerRecetaState> {
  try {
    const vistaPrevia = await leerRecetaPdf(formData.get("archivo"));
    return { status: "success", vistaPrevia };
  } catch (error) {
    return { status: "error", message: actionErrorMessage(error, "No se pudo leer el PDF.") };
  }
}

/** Search/QR text stays in POST body (never in a URL); validated before any network call. */
export async function leerRecetaQrAction(_prevState: LeerRecetaState, formData: FormData): Promise<LeerRecetaState> {
  try {
    const vistaPrevia = await leerRecetaQr(formData.get("codigo"));
    return { status: "success", vistaPrevia };
  } catch (error) {
    const { message, fields } = actionError(error, "No se pudo leer el QR.");
    return fields?.includes("codigo") ? { status: "error", message, campo: "codigo" } : { status: "error", message };
  }
}

export async function importarRecetaAction(_prevState: RecetaActionState, formData: FormData): Promise<RecetaActionState> {
  return conOperador(formData, async (): Promise<RecetaActionState> => {
    let nueva: { id: string; numeroInterno: string };
    try {
      nueva = await importarReceta(JSON.parse(String(formData.get("importacionJson") ?? "{}")));
      revalidatePath("/recetas");
    } catch (error) {
      return fromError(error, "No se pudo importar la receta.");
    }
    const avisos = await generarFichasYCotizaciones(nueva.id, { soloSiDesactualizadas: false });
    return { status: "success", message: "Receta importada.", id: nueva.id, numeroInterno: nueva.numeroInterno, redirigirA: urlTrasRegistrar(nueva.id, avisos) };
  });
}

export async function anularRecetaAction(_prevState: RecetaActionState, formData: FormData): Promise<RecetaActionState> {
  return conOperador(formData, async (): Promise<RecetaActionState> => {
    try {
      const id = String(formData.get("id") ?? "");
      await anularReceta({ id, motivo: String(formData.get("motivo") ?? "") });
      revalidatePath("/recetas");
      revalidatePath(`/recetas/${id}`);
      return { status: "success", message: "Receta anulada.", id };
    } catch (error) {
      return fromError(error, "No se pudo anular la receta.");
    }
  });
}

export async function marcarPagoRecetaAction(_prevState: RecetaActionState, formData: FormData): Promise<RecetaActionState> {
  return conOperador(formData, async (): Promise<RecetaActionState> => {
    try {
      const id = String(formData.get("id") ?? "");
      const pagada = formData.get("pagada") === "true";
      await marcarPagoReceta({ id, pagada });
      revalidatePath("/recetas");
      revalidatePath(`/recetas/${id}`);
      return { status: "success", message: pagada ? "Receta marcada como pagada." : "Receta marcada como impaga.", id };
    } catch (error) {
      return fromError(error, "No se pudo actualizar el pago de la receta.");
    }
  });
}

// Search term travels only as POST FormData, never in a URL.
export async function buscarPacientesParaRecetaAction(prevState: BuscarPersonaState, formData: FormData): Promise<BuscarPersonaState> {
  const q = String(formData.get("q") ?? "").trim();
  try {
    const result = await listPacientes({ search: q.length > 0 ? q : undefined, soloVigentes: true, page: 1, pageSize: 10 });
    return { status: "success", items: result.items.map((p) => ({ id: p.id, nombre: p.nombre, apellido: p.apellido })) };
  } catch (error) {
    const message = actionErrorMessage(error, "No se pudo buscar pacientes.");
    return { status: "error", message, items: prevState.items };
  }
}

/** Returns `null` on read failure so the form keeps what was typed (openspec/specs/domicilios/spec.md). */
export async function domiciliosPacienteParaRecetaAction(id: string): Promise<{ domicilio: string | null; domicilioEntrega: string | null } | null> {
  try {
    const paciente = await getPaciente(id);
    return paciente ? { domicilio: paciente.domicilio, domicilioEntrega: paciente.domicilioEntrega } : null;
  } catch (error) {
    actionErrorMessage(error, "No se pudieron leer los domicilios del cliente.");
    return null;
  }
}

export async function crearPacienteRapidoAction(_prevState: CrearPersonaRapidaState, formData: FormData): Promise<CrearPersonaRapidaState> {
  try {
    const nombre = String(formData.get("nombre") ?? "");
    const apellido = String(formData.get("apellido") ?? "");
    const dniRaw = String(formData.get("dni") ?? "").trim();
    const telefono = String(formData.get("telefono") ?? "");
    const nueva = await crearPacienteDesdeReceta({ nombre, apellido, dni: dniRaw.length > 0 ? dniRaw : undefined, telefono });
    return { status: "success", persona: { id: nueva.id, nombre, apellido } };
  } catch (error) {
    return actionError(error, "No se pudo crear el paciente.");
  }
}

export async function buscarMedicosParaRecetaAction(prevState: BuscarPersonaState, formData: FormData): Promise<BuscarPersonaState> {
  const q = String(formData.get("q") ?? "").trim();
  try {
    const result = await listMedicos({ search: q.length > 0 ? q : undefined, soloVigentes: true, page: 1, pageSize: 10 });
    return { status: "success", items: result.items.map((m) => ({ id: m.id, nombre: m.nombre, apellido: m.apellido })) };
  } catch (error) {
    const message = actionErrorMessage(error, "No se pudo buscar médicos.");
    return { status: "error", message, items: prevState.items };
  }
}

export async function crearMedicoRapidoAction(_prevState: CrearPersonaRapidaState, formData: FormData): Promise<CrearPersonaRapidaState> {
  try {
    const nombre = String(formData.get("nombre") ?? "");
    const apellido = String(formData.get("apellido") ?? "");
    const matricula = String(formData.get("matricula") ?? "");
    const matriculaJurisdiccion = String(formData.get("matriculaJurisdiccion") ?? "") as JurisdiccionMatricula;
    const nuevo = await crearMedicoDesdeReceta({ nombre, apellido, matricula, matriculaJurisdiccion });
    return { status: "success", persona: { id: nuevo.id, nombre, apellido } };
  } catch (error) {
    return actionError(error, "No se pudo crear el médico.");
  }
}

export interface BuscarDrogasState {
  status: "idle" | "success" | "error";
  items: DrogaOpcion[];
  message?: string;
}

export async function buscarDrogasParaRecetaAction(prevState: BuscarDrogasState, formData: FormData): Promise<BuscarDrogasState> {
  const q = String(formData.get("q") ?? "").trim();
  try {
    const items = await listDrogasParaReceta(q.length > 0 ? q : undefined);
    return { status: "success", items };
  } catch (error) {
    const message = actionErrorMessage(error, "No se pudo buscar drogas.");
    return { status: "error", message, items: prevState.items };
  }
}
