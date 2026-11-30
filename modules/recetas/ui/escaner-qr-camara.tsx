"use client";

/**
 * Camera QR scanner (openspec/specs/importacion-receta-qr/spec.md): output is untrusted and submitted through
 * the same form/server validation. Stops all MediaStream tracks on decode, close, unmount, or tab hide.
 */
import { useEffect, useRef, useState } from "react";
import { AlertCircle, RefreshCw, X } from "lucide-react";
import {
  MENSAJE_CAMARA_CERRADA_AL_SALIR,
  MENSAJE_CAMARA_ESCANEANDO,
  MENSAJE_CAMARA_NO_ES_RECETA,
  MENSAJE_CAMARA_SOLICITANDO,
  RESTRICCIONES_CAMARA,
  accionTrasFallos,
  accionTrasObtenerCamara,
  claseErrorCamara,
  dimensionesFrame,
  esQrNoReceta,
  estadoPermiteReintentar,
  evaluarLecturaQr,
  mensajeEstadoCamara,
  motorLectura,
  pistaVigente,
  soporteCamara,
  type EntornoCamara,
  type EstadoMensajeCamara,
  type UltimaLecturaQr,
} from "./camara-qr";

/** ~8 fps; plenty for a steady QR. */
const INTERVALO_LECTURA_MS = 125;
/** Downscale for fast jsQR decoding on mobile. */
const ANCHO_MAXIMO_FRAME = 640;

/** WICG Shape Detection API (missing from TS DOM lib). */
interface DetectorDeCodigos {
  detect(fuente: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
interface ConstructorDetector {
  new (opciones: { formats: string[] }): DetectorDeCodigos;
  getSupportedFormats(): Promise<string[]>;
}

type EstadoEscaner = { tipo: "solicitando" } | { tipo: "escaneando" } | { tipo: "mensaje"; estado: EstadoMensajeCamara };

export interface EscanerQrCamaraProps {
  onLeido: (texto: string) => void;
  onCerrar: (mensaje?: string) => void;
  onAnunciar: (mensaje: string) => void;
}

export function leerEntornoCamara(detectorSoportaQr: boolean): EntornoCamara {
  const politica = (document as Document & { featurePolicy?: { allowsFeature(nombre: string): boolean } }).featurePolicy;
  return {
    isSecureContext: window.isSecureContext,
    tieneGetUserMedia: typeof navigator.mediaDevices?.getUserMedia === "function",
    politicaPermiteCamara: politica ? politica.allowsFeature("camera") : undefined,
    detectorSoportaQr,
  };
}

async function detectorNativoParaQr(): Promise<DetectorDeCodigos | null> {
  const Constructor = (globalThis as { BarcodeDetector?: ConstructorDetector }).BarcodeDetector;
  if (!Constructor) return null;
  try {
    if (!(await Constructor.getSupportedFormats()).includes("qr_code")) return null;
    return new Constructor({ formats: ["qr_code"] });
  } catch {
    return null;
  }
}

export function EscanerQrCamara({ onLeido, onCerrar, onAnunciar }: EscanerQrCamaraProps) {
  const [estado, setEstado] = useState<EstadoEscaner>({ tipo: "solicitando" });
  const [pistaNoEsReceta, setPistaNoEsReceta] = useState(false);
  const [intento, setIntento] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const botonCerrarRef = useRef<HTMLButtonElement>(null);
  // Read callbacks via ref so the camera effect only restarts on `intento`, not parent re-renders.
  const callbacks = useRef({ onLeido, onCerrar, onAnunciar });
  useEffect(() => {
    callbacks.current = { onLeido, onCerrar, onAnunciar };
  });

  useEffect(() => {
    let terminado = false;
    let stream: MediaStream | null = null;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    let ultima: UltimaLecturaQr | null = null;
    let politicaPermiteCamara: boolean | undefined;

    const detener = () => {
      terminado = true;
      clearTimeout(temporizador);
      stream?.getTracks().forEach((pista) => pista.stop());
      stream = null;
      const video = videoRef.current;
      if (video) video.srcObject = null;
    };

    const mostrarMensaje = (mensajeEstado: EstadoMensajeCamara) => {
      setEstado({ tipo: "mensaje", estado: mensajeEstado });
      callbacks.current.onAnunciar(mensajeEstadoCamara(mensajeEstado));
    };

    const terminarConMensaje = (mensajeEstado: EstadoMensajeCamara) => {
      detener();
      mostrarMensaje(mensajeEstado);
    };

    const alOcultarse = () => {
      if (document.visibilityState !== "hidden" || terminado) return;
      detener();
      callbacks.current.onCerrar(MENSAJE_CAMARA_CERRADA_AL_SALIR);
    };

    // Unplugged/revoked camera would otherwise spin on a frozen frame.
    const alDesconectarse = () => {
      if (!terminado) terminarConMensaje("desconectada");
    };

    async function iniciar() {
      const detector = await detectorNativoParaQr();
      if (terminado) return;
      const entorno = leerEntornoCamara(detector !== null);
      politicaPermiteCamara = entorno.politicaPermiteCamara;
      const soporte = soporteCamara(entorno);
      if (soporte !== "ok") return mostrarMensaje(soporte);

      try {
        const obtenido = await navigator.mediaDevices.getUserMedia(RESTRICCIONES_CAMARA);
        // Unmounted while waiting for permission: stop tracks immediately.
        if (terminado) return obtenido.getTracks().forEach((pista) => pista.stop());
        stream = obtenido;
      } catch (error) {
        if (!terminado) mostrarMensaje(claseErrorCamara(error, politicaPermiteCamara));
        return;
      }

      // User may have switched tabs before `visibilitychange` listener attached.
      if (accionTrasObtenerCamara(document.visibilityState) === "pausar") return terminarConMensaje("pausada");
      stream.addEventListener("inactive", alDesconectarse);
      stream.getTracks().forEach((pista) => pista.addEventListener("ended", alDesconectarse));

      const video = videoRef.current;
      if (!video) return detener();
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Autoplay may reject if unmounted mid-start; `terminado` checks below handle cleanup.
      }
      if (terminado) return;
      setEstado({ tipo: "escaneando" });
      callbacks.current.onAnunciar(MENSAJE_CAMARA_ESCANEANDO);

      let motor: "barcode-detector" | "jsqr" = motorLectura(entorno) === "barcode-detector" && detector ? "barcode-detector" : "jsqr";
      let leerFrame: () => Promise<string[]>;
      try {
        leerFrame = await crearLectorDeFrames(motor, video, detector);
      } catch {
        if (!terminado) terminarConMensaje("error");
        return;
      }
      if (terminado) return;

      let fallos = 0;
      let pistaDesde: number | null = null;
      let pistaVisible = false;

      const ciclo = async () => {
        let textos: string[] = [];
        let fallo = false;
        try {
          textos = await leerFrame();
          fallos = 0;
        } catch {
          // Single frame decode errors are ignored; repeated throws indicate a broken decoder.
          fallo = true;
          fallos += 1;
        }
        if (terminado) return;
        if (fallo) {
          const accion = accionTrasFallos(fallos, motor);
          if (accion === "error") return terminarConMensaje("error");
          if (accion === "usar-jsqr") {
            try {
              leerFrame = await crearLectorDeFrames("jsqr", video, null);
              motor = "jsqr";
              fallos = 0;
            } catch {
              if (!terminado) terminarConMensaje("error");
              return;
            }
            if (terminado) return;
          }
        }
        const ahora = Date.now();
        for (const texto of textos) {
          const resultado = evaluarLecturaQr(texto, ahora, ultima);
          ultima = resultado.ultima;
          if (resultado.veredicto === "receta") {
            detener();
            callbacks.current.onLeido(texto.trim());
            return;
          }
          // Refresh hint timer while non-receta QR stays in view (even when dedupe ignores repeats).
          if (esQrNoReceta(texto)) {
            pistaDesde = ahora;
            if (!pistaVisible) {
              pistaVisible = true;
              setPistaNoEsReceta(true);
              callbacks.current.onAnunciar(MENSAJE_CAMARA_NO_ES_RECETA);
            }
          }
        }
        if (pistaVisible && !pistaVigente(pistaDesde, ahora)) {
          pistaVisible = false;
          pistaDesde = null;
          setPistaNoEsReceta(false);
        }
        temporizador = setTimeout(ciclo, INTERVALO_LECTURA_MS);
      };
      temporizador = setTimeout(ciclo, INTERVALO_LECTURA_MS);
    }

    document.addEventListener("visibilitychange", alOcultarse);
    void iniciar();
    return () => {
      document.removeEventListener("visibilitychange", alOcultarse);
      detener();
    };
  }, [intento]);

  const reintentar = () => {
    setPistaNoEsReceta(false);
    setEstado({ tipo: "solicitando" });
    setIntento((n) => n + 1);
    botonCerrarRef.current?.focus();
  };

  const mensaje =
    estado.tipo === "mensaje" ? mensajeEstadoCamara(estado.estado) : estado.tipo === "escaneando" ? MENSAJE_CAMARA_ESCANEANDO : MENSAJE_CAMARA_SOLICITANDO;
  const esProblema = estado.tipo === "mensaje";
  const necesitaRecarga = estado.tipo === "mensaje" && estado.estado === "bloqueada-politica";
  const puedeReintentar = estado.tipo === "mensaje" && estadoPermiteReintentar(estado.estado);

  return (
    <div className="flex flex-col gap-3 sm:max-w-sm">
      {esProblema ? null : (
        <video
          ref={videoRef}
          aria-label="Vista de la cámara para escanear el QR de la receta"
          muted
          playsInline
          className="aspect-video w-full rounded-lg bg-zinc-900 object-cover"
        />
      )}
      <div className={esProblema ? "alert alert-danger" : "alert alert-info"}>
        {esProblema ? <AlertCircle aria-hidden /> : null}
        <p>{pistaNoEsReceta && estado.tipo === "escaneando" ? `${mensaje} ${MENSAJE_CAMARA_NO_ES_RECETA}` : mensaje}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {necesitaRecarga ? (
          <button type="button" onClick={() => window.location.reload()} className="btn btn-primary btn-sm">
            Recargar la página
          </button>
        ) : null}
        {puedeReintentar ? (
          <button type="button" onClick={reintentar} className="btn btn-primary btn-sm">
            <RefreshCw className="size-4" aria-hidden />
            Reintentar
          </button>
        ) : null}
        <button ref={botonCerrarRef} type="button" onClick={() => callbacks.current.onCerrar()} className="btn btn-secondary btn-sm">
          <X className="size-4" aria-hidden />
          Cerrar cámara
        </button>
      </div>
    </div>
  );
}

async function crearLectorDeFrames(motor: "barcode-detector" | "jsqr", video: HTMLVideoElement, detector: DetectorDeCodigos | null): Promise<() => Promise<string[]>> {
  if (motor === "barcode-detector" && detector) {
    return async () => (await detector.detect(video)).map((codigo) => codigo.rawValue);
  }

  const { default: jsQR } = await import("jsqr");
  const lienzo = document.createElement("canvas");
  const contexto = lienzo.getContext("2d", { willReadFrequently: true });
  if (!contexto) throw new Error("canvas without a 2D context");
  return async () => {
    if (video.readyState < 2 || video.videoWidth === 0) return [];
    const { ancho, alto } = dimensionesFrame(video.videoWidth, video.videoHeight, ANCHO_MAXIMO_FRAME);
    // Only reassign dimensions when video size changes to avoid reallocating the canvas bitmap.
    if (lienzo.width !== ancho || lienzo.height !== alto) {
      lienzo.width = ancho;
      lienzo.height = alto;
    }
    contexto.drawImage(video, 0, 0, ancho, alto);
    const { data, width, height } = contexto.getImageData(0, 0, ancho, alto);
    const codigo = jsQR(data, width, height, { inversionAttempts: "dontInvert" });
    return codigo ? [codigo.data] : [];
  };
}
