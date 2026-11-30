/**
 * QR reader UI mode (openspec/changes/lector-qr-configurable): only controls camera button visibility, never reading logic.
 * Precedence: per-equipo browser choice > farmacia setting > CAMARA (unknown values ignored).
 */

export const MODOS_LECTOR_QR = ["CAMARA", "LECTOR"] as const;

export type ModoLectorQr = (typeof MODOS_LECTOR_QR)[number];

export const MODO_LECTOR_QR_POR_DEFECTO: ModoLectorQr = "CAMARA";

export const ETIQUETA_MODO_LECTOR_QR: Record<ModoLectorQr, string> = {
  CAMARA: "Cámara",
  LECTOR: "Lector USB",
};

export type EleccionEquipoLectorQr = ModoLectorQr | "FARMACIA";

export const ELECCION_EQUIPO_SEGUN_FARMACIA = "FARMACIA" as const;

export function parseModoLectorQr(valor: string | null | undefined): ModoLectorQr | null {
  return MODOS_LECTOR_QR.find((modo) => modo === valor) ?? null;
}

export function resolverModoLectorQr({ farmacia, equipo }: { farmacia: string | null | undefined; equipo: string | null | undefined }): ModoLectorQr {
  return parseModoLectorQr(equipo) ?? parseModoLectorQr(farmacia) ?? MODO_LECTOR_QR_POR_DEFECTO;
}
