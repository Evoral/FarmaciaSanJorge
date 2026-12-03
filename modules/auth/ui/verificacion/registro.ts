import type { ComponentType } from "react";
import type { MetodoVerificacion } from "../../domain/verificacion/metodo";
import { CampoPin } from "./metodos/pin";

export interface CampoDeMetodoProps {
  valor: string;
  onChange: (valor: string) => void;
}

export interface EntradaCliente {
  readonly Campo: ComponentType<CampoDeMetodoProps>;
  readonly instruccion: string;
}

export const REGISTRO_UI: { [M in MetodoVerificacion]: EntradaCliente } = {
  PIN: {
    Campo: CampoPin,
    instruccion: "Ingresá tu PIN. La acción queda registrada a tu nombre.",
  },
};
