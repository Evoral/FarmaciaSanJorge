import type { DescripcionDeMetodo } from "../metodo";

export const DESCRIPCION_PIN: DescripcionDeMetodo<"PIN"> = {
  metodo: "PIN",
  etiqueta: "PIN",
  claves: ["pin"],
  siempreHabilitado: true,
  credencial: false,
};
