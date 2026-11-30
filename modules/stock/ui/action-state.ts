import type { VistaPreviaFactura } from "../domain/importacion-factura-compra";
import type { ImportarPlanillaExcelResultado } from "../application/importar-planilla-excel";

export type StockActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[] }
  | { status: "operador-required" }
  | { status: "success"; message?: string; redirigirA?: string; partidaId?: string };

export const IDLE_STATE: StockActionState = { status: "idle" };

export type LeerFacturaPdfState = { status: "idle" } | { status: "error"; message: string } | { status: "success"; vistaPrevia: VistaPreviaFactura };

export const IDLE_LEER_FACTURA_STATE: LeerFacturaPdfState = { status: "idle" };

export type ImportarPlanillaExcelState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | {
      status: "success";
      message: string;
      resultado: ImportarPlanillaExcelResultado;
    };

export const IDLE_IMPORTAR_PLANILLA_EXCEL_STATE: ImportarPlanillaExcelState = {
  status: "idle",
};
