import type { DescripcionSinCredencial } from "../metodo";

export const DESCRIPCION_PIN: DescripcionSinCredencial<"PIN"> = {
  metodo: "PIN",
  etiqueta: "PIN",
  claves: ["pin"],
  siempreHabilitado: true,
  credencial: false,
};
