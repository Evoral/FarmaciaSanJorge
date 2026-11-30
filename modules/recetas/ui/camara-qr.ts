/** Pure camera scanner decisions (openspec/specs/importacion-receta-qr/spec.md), testable without a DOM. */
import { extraerHashRcta } from "../domain/receta-qr";

export interface EntornoCamara {
  isSecureContext: boolean;
  tieneGetUserMedia: boolean;
  politicaPermiteCamara: boolean | undefined;
  detectorSoportaQr: boolean;
}

export type SoporteCamara = "ok" | "inseguro" | "sin-api" | "bloqueada-politica";

export function soporteCamara(env: EntornoCamara): SoporteCamara {
  if (!env.isSecureContext) return "inseguro";
  if (!env.tieneGetUserMedia) return "sin-api";
  if (env.politicaPermiteCamara === false) return "bloqueada-politica";
  return "ok";
}

export type MotorLectura = "barcode-detector" | "jsqr" | "sin-camara";

export function motorLectura(env: EntornoCamara): MotorLectura {
  if (soporteCamara(env) !== "ok") return "sin-camara";
  return env.detectorSoportaQr ? "barcode-detector" : "jsqr";
}

export type ClaseErrorCamara = "permiso-denegado" | "sin-camara" | "en-uso" | "bloqueada-politica" | "error";

export type EstadoMensajeCamara = ClaseErrorCamara | "inseguro" | "sin-api" | "desconectada" | "pausada";

export const RESTRICCIONES_CAMARA = { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false } as const;

const ERRORES_DE_PERMISO = new Set(["NotAllowedError", "SecurityError"]);
const ERRORES_SIN_CAMARA = new Set(["NotFoundError", "OverconstrainedError"]);

function nombreDeError(err: unknown): string | null {
  if (typeof err === "object" && err !== null && "name" in err && typeof err.name === "string") return err.name;
  return null;
}

/** Permission error under a blocking Permissions-Policy requires a page reload, not retrying. */
export function claseErrorCamara(err: unknown, politicaPermiteCamara: boolean | undefined): ClaseErrorCamara {
  const nombre = nombreDeError(err);
  if (nombre === null) return "error";
  if (ERRORES_DE_PERMISO.has(nombre)) return politicaPermiteCamara === false ? "bloqueada-politica" : "permiso-denegado";
  if (ERRORES_SIN_CAMARA.has(nombre)) return "sin-camara";
  if (nombre === "NotReadableError") return "en-uso";
  return "error";
}

const SALIDA_MANUAL = "Podés escribir o pegar el link de la receta.";

const MENSAJES_ESTADO_CAMARA: Readonly<Record<EstadoMensajeCamara, string>> = {
  inseguro: `La cámara solo funciona en una conexión segura (HTTPS). ${SALIDA_MANUAL}`,
  "sin-api": `Este navegador no permite usar la cámara. ${SALIDA_MANUAL}`,
  "bloqueada-politica": `Esta página se cargó sin permiso para usar la cámara. Recargá la página para activarla. ${SALIDA_MANUAL}`,
  "permiso-denegado": `No hay permiso para usar la cámara. Permitilo en el navegador y volvé a intentar. ${SALIDA_MANUAL}`,
  "sin-camara": `No se encontró una cámara en este dispositivo. ${SALIDA_MANUAL}`,
  "en-uso": `La cámara está siendo usada por otra aplicación. Cerrala y volvé a intentar. ${SALIDA_MANUAL}`,
  error: `No se pudo abrir la cámara. ${SALIDA_MANUAL}`,
  desconectada: `La cámara se desconectó. Volvé a intentar. ${SALIDA_MANUAL}`,
  pausada: `Cámara pausada porque la pestaña estaba oculta. Tocá Reintentar para reanudar. ${SALIDA_MANUAL}`,
};

export function mensajeEstadoCamara(estado: EstadoMensajeCamara): string {
  return MENSAJES_ESTADO_CAMARA[estado];
}

export function estadoPermiteReintentar(estado: EstadoMensajeCamara): boolean {
  return estado !== "inseguro" && estado !== "sin-api" && estado !== "bloqueada-politica";
}

export const MAX_FALLOS_DETECTOR = 5;

/** After `MAX_FALLOS_DETECTOR` consecutive decoder throws, fall back to jsQR or stop with error. */
export function accionTrasFallos(fallos: number, motor: "barcode-detector" | "jsqr"): "seguir" | "usar-jsqr" | "error" {
  if (fallos < MAX_FALLOS_DETECTOR) return "seguir";
  return motor === "barcode-detector" ? "usar-jsqr" : "error";
}

/** Permission prompt can resolve after switching tabs; never keep camera active when hidden. */
export function accionTrasObtenerCamara(visibilidad: string): "continuar" | "pausar" {
  return visibilidad === "hidden" ? "pausar" : "continuar";
}

export const VENTANA_DEDUPE_MS = 3000;

export interface UltimaLecturaQr {
  texto: string;
  instante: number;
}

export type VeredictoLecturaQr = "vacia" | "duplicada" | "no-receta" | "receta";

/** Deduplicates repeated frames within `VENTANA_DEDUPE_MS` without extending the window on repeats. */
export function evaluarLecturaQr(
  texto: string,
  ahora: number,
  ultima: UltimaLecturaQr | null,
): { veredicto: VeredictoLecturaQr; ultima: UltimaLecturaQr | null } {
  const limpio = texto.trim();
  if (limpio === "") return { veredicto: "vacia", ultima };
  if (ultima !== null && ultima.texto === limpio && ahora - ultima.instante < VENTANA_DEDUPE_MS) return { veredicto: "duplicada", ultima };
  return { veredicto: extraerHashRcta(limpio) === null ? "no-receta" : "receta", ultima: { texto: limpio, instante: ahora } };
}

export const VIGENCIA_PISTA_MS = 3000;

export function esQrNoReceta(texto: string): boolean {
  const limpio = texto.trim();
  return limpio !== "" && extraerHashRcta(limpio) === null;
}

export function pistaVigente(desde: number | null, ahora: number): boolean {
  return desde !== null && ahora - desde < VIGENCIA_PISTA_MS;
}

export function dimensionesFrame(anchoVideo: number, altoVideo: number, anchoMaximo: number): { ancho: number; alto: number } {
  const escala = Math.min(1, anchoMaximo / anchoVideo);
  return { ancho: Math.round(anchoVideo * escala), alto: Math.round(altoVideo * escala) };
}

export interface FormularioEnviable {
  requestSubmit?: () => void;
  querySelector(selector: string): unknown;
}

/** Safari <16 lacks `requestSubmit`; clicking the submit button triggers the same `submit` event. */
export function enviarFormulario(formulario: FormularioEnviable): void {
  if (typeof formulario.requestSubmit === "function") formulario.requestSubmit();
  else (formulario.querySelector('button[type="submit"]') as { click(): void } | null)?.click();
}

export const MENSAJE_CAMARA_SOLICITANDO = "Solicitando permiso para usar la cámara…";
export const MENSAJE_CAMARA_ESCANEANDO = "Cámara activa. Apuntá al QR de la receta.";
export const MENSAJE_CAMARA_NO_ES_RECETA = "Ese QR no es de una receta. Seguí buscando.";
export const MENSAJE_CAMARA_CERRADA = "Cámara cerrada.";
/** Announced when a QR is decoded while a previous reading is still in flight. */
export const MENSAJE_CAMARA_LECTURA_EN_CURSO = "Ya se está leyendo una receta. Cuando termine, escaneá de nuevo si hace falta.";
export const MENSAJE_CAMARA_CERRADA_AL_SALIR = "Cámara cerrada al salir de la pestaña.";
