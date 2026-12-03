import type { ComponentType } from "react";
import type { MetodoVerificacion } from "../../domain/verificacion/metodo";
import { CampoHuella } from "./metodos/huella";
import { CampoPin } from "./metodos/pin";

export interface CampoDeMetodoProps {
  valor?: string;
  onChange?: (valor: string) => void;
  id?: string;
  name?: string;
  ariaInvalid?: boolean;
  autoFocus?: boolean;
  etiqueta?: string;
}

export interface EnrolamientoUi {
  readonly etiquetaCampo: string;
  readonly descripcion: string;
}

export interface EntradaCliente {
  readonly Campo: ComponentType<CampoDeMetodoProps>;
  readonly instruccion: string;
  readonly enrolamiento?: EnrolamientoUi;
}

export const REGISTRO_UI: { [M in MetodoVerificacion]: EntradaCliente } = {
  PIN: {
    Campo: CampoPin,
    instruccion: "Ingresá tu PIN. La acción queda registrada a tu nombre.",
  },
  HUELLA: {
    Campo: CampoHuella,
    instruccion: "Pasá tu dedo por el lector. La acción queda registrada a tu nombre.",
    enrolamiento: {
      etiquetaCampo: "Código de huella",
      descripcion: "Pasá tu dedo por el lector para registrar o reemplazar tu código de huella en las cuentas de sector.",
    },
  },
};
