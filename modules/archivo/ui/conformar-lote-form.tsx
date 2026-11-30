"use client";

/** Submits only period and ubicación via POST so `conformarLote` recomputes eligible recetas atomically server-side. */
import { conformarLoteAction } from "./actions";
import { SimpleForm } from "@/shared/ui/simple-form";

export interface ConformarLoteFormProps {
  periodoDesde: string;
  periodoHasta: string;
  ubicacion: string;
  cantidadElegibles: number;
}

export function ConformarLoteForm({ periodoDesde, periodoHasta, ubicacion, cantidadElegibles }: ConformarLoteFormProps) {
  return (
    <SimpleForm action={conformarLoteAction} submitLabel="Confirmar y conformar lote" pendingLabel="Conformando…" submitDisabled={cantidadElegibles === 0}>
      <input type="hidden" name="periodoDesde" value={periodoDesde} />
      <input type="hidden" name="periodoHasta" value={periodoHasta} />
      <input type="hidden" name="ubicacion" value={ubicacion} />
      <p className="text-[0.8125rem] leading-relaxed text-zinc-600">
        {cantidadElegibles === 0 ? (
          "No hay recetas para archivar en este período."
        ) : (
          <>
            Se van a archivar <strong className="text-zinc-900">{cantidadElegibles}</strong> {cantidadElegibles === 1 ? "receta" : "recetas"} en{" "}
            <strong className="text-zinc-900">{ubicacion}</strong>.
          </>
        )}
      </p>
    </SimpleForm>
  );
}
