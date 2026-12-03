import type { ComponentType } from "react";
import { Fingerprint, type LucideIcon } from "lucide-react";
import type { MetodoConCredencial } from "../../domain/verificacion/catalogo";
import type { MetodoVerificacion } from "../../domain/verificacion/metodo";
import { CampoHuella, CampoHuellaDeFormulario } from "./metodos/huella";
import { CampoPin } from "./metodos/pin";

/** The operador dialog's field: controlled, focuses itself on mount. */
export interface CampoDeMetodoProps {
  valor: string;
  onChange: (valor: string) => void;
}

/** The input of a Server Action form (Mi cuenta): uncontrolled, submitted under `name`; the form renders the label. */
export interface CampoDeFormularioProps {
  id: string;
  name: string;
  ariaInvalid: boolean;
}

export interface EnrolamientoUi {
  readonly Campo: ComponentType<CampoDeFormularioProps>;
  readonly icono: LucideIcon;
  readonly etiquetaCampo: string;
  readonly descripcion: string;
  readonly ayudaEliminar: string;
}

export interface EntradaCliente {
  readonly Campo: ComponentType<CampoDeMetodoProps>;
  readonly instruccion: string;
}

type EntradaClienteDe<M extends MetodoVerificacion> = M extends MetodoConCredencial
  ? EntradaCliente & { readonly enrolamiento: EnrolamientoUi }
  : EntradaCliente;

export const REGISTRO_UI: { [M in MetodoVerificacion]: EntradaClienteDe<M> } = {
  PIN: {
    Campo: CampoPin,
    instruccion: "Ingresá tu PIN. La acción queda registrada a tu nombre.",
  },
  HUELLA: {
    Campo: CampoHuella,
    instruccion: "Pasá tu dedo por el lector. La acción queda registrada a tu nombre.",
    enrolamiento: {
      Campo: CampoHuellaDeFormulario,
      icono: Fingerprint,
      etiquetaCampo: "Código de huella",
      descripcion: "Pasá tu dedo por el lector para registrar o reemplazar tu código de huella en las cuentas de sector.",
      ayudaEliminar: "Borra la huella registrada. La persona podrá volver a registrarla desde Mi cuenta. No cierra sus sesiones ni cambia su contraseña.",
    },
  },
};

export function enrolamientoDe(metodo: MetodoConCredencial): EnrolamientoUi {
  return REGISTRO_UI[metodo].enrolamiento;
}
