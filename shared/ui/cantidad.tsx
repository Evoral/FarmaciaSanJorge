import type { CantidadFormateada } from "@/shared/format/cantidad";

export function Cantidad({ valor }: { valor: CantidadFormateada }) {
  return (
    <span title={valor.exacto} className="whitespace-nowrap">
      {valor.texto}
    </span>
  );
}
