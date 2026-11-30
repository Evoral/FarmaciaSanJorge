import type { EntradaGuia } from "./guia";

export type SalidaModelo = {
  readonly respuesta: string;
  readonly entradaId: string | null;
  readonly necesitaDetalle: boolean;
};

export const CARTEL_FUERA_DE_OPCIONES =
  "No lo encuentro entre tus opciones. Puede que lo haga otro rol: preguntale a tu director técnico o al administrador.";

export const MENSAJE_AYUDA_NO_DISPONIBLE =
  "La ayuda no está disponible en este momento.";

export type EntradaRespondida = {
  readonly id: string;
  readonly titulo: string;
  readonly ruta: string;
};

export type RespuestaResuelta =
  | {
      readonly tipo: "fuera_de_opciones";
      readonly respuesta: typeof CARTEL_FUERA_DE_OPCIONES;
    }
  | {
      readonly tipo: "respondida";
      readonly respuesta: string;
      readonly entrada: EntradaRespondida;
    }
  | {
      readonly tipo: "invalida";
    };

/**
 * Trust boundary: ignores model text when `entradaId === null`, and derives
 * `titulo`/`ruta` strictly from `permitidas` (never from model output).
 */
export function resolverRespuesta(
  salida: SalidaModelo,
  permitidas: readonly EntradaGuia[]
): RespuestaResuelta {
  if (salida.entradaId === null) {
    return {
      tipo: "fuera_de_opciones",
      respuesta: CARTEL_FUERA_DE_OPCIONES,
    };
  }

  const entrada = permitidas.find((e) => e.id === salida.entradaId);
  if (!entrada) {
    return { tipo: "invalida" };
  }

  const textoRespuesta = salida.respuesta.trim();
  const respuesta = textoRespuesta.length > 0 ? textoRespuesta : entrada.pasos;

  return {
    tipo: "respondida",
    respuesta,
    entrada: {
      id: entrada.id,
      titulo: entrada.titulo,
      ruta: entrada.ruta,
    },
  };
}

export function requiereSegundaConsulta(
  salida: SalidaModelo,
  focoId: string | null | undefined,
  permitidas: readonly EntradaGuia[]
): boolean {
  return (
    salida.necesitaDetalle === true &&
    salida.entradaId !== null &&
    salida.entradaId !== focoId &&
    permitidas.some((entrada) => entrada.id === salida.entradaId)
  );
}
