import Link from "next/link";
import type { ReactNode } from "react";
import type { ItemPendiente } from "@/modules/preparaciones/application/list-recetas-pendientes";
import { FORMA_FARMACEUTICA_LABELS, etiquetaDe } from "@/shared/labels/enum-labels";
import { Avatar } from "@/shared/ui/avatar";

/** The ítem as the other tabs name it. */
export function nombreItem(item: Pick<ItemPendiente, "itemDescripcion" | "formaFarmaceutica">): string {
  return item.itemDescripcion ?? etiquetaDe(FORMA_FARMACEUTICA_LABELS, item.formaFarmaceutica);
}

/** Receta Nº cell: the number plus, on small screens, the data of the hidden columns. */
export function CeldaReceta({ recetaId, numero, paciente, extra }: { recetaId: string; numero: string; paciente: string; extra?: ReactNode }) {
  return (
    <td className="px-2 py-2.5 sm:px-3">
      <Link href={`/recetas/${recetaId}`} className="font-mono font-semibold underline-offset-2 hover:underline">
        {numero}
      </Link>
      <span className="block max-w-[8.5rem] truncate text-xs text-zinc-600 sm:max-w-[12rem] md:hidden" title={paciente}>
        {paciente}
      </span>
      {extra ? <span className="block text-xs text-zinc-500 tabular-nums lg:hidden">{extra}</span> : null}
    </td>
  );
}

export function CeldaPaciente({ nombre }: { nombre: string }) {
  return (
    <td className="hidden px-3 py-2.5 md:table-cell">
      <span className="flex min-w-0 items-center gap-2.5">
        <Avatar name={nombre} />
        <span className="block min-w-0 max-w-[16rem] truncate font-medium text-zinc-900" title={nombre}>
          {nombre}
        </span>
      </span>
    </td>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th scope="col" className={`px-2 py-2 sm:px-3 ${className ?? ""}`}>
      {children}
    </th>
  );
}
