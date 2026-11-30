"use client";

/**
 * "Filtrar por partida" control (openspec/specs/historial-droga/spec.md): drops `page` on every filter change.
 * Options and selection come from the use case (validated against the droga), never from the raw URL; kept separate
 * from other modules' UI.
 */
import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { Combobox, filtrarOpciones } from "@/shared/ui/combobox";
import { etiquetaPartidaOpcion, hrefHistorialDroga } from "../domain/historial";
import type { PartidaOpcion } from "../domain/historial";

export interface HistorialFiltroPartidasProps {
  elegidas: readonly PartidaOpcion[];
  restantes: readonly PartidaOpcion[];
  baseHref: string;
}

export function HistorialFiltroPartidas({ elegidas, restantes, baseHref }: HistorialFiltroPartidasProps) {
  const router = useRouter();
  const seleccionadas = elegidas.map((p) => p.id);
  const search = useMemo(() => filtrarOpciones(restantes.map((p) => ({ value: p.id, label: etiquetaPartidaOpcion(p) }))), [restantes]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {restantes.length > 0 ? (
        <div className="w-full min-w-0 sm:w-80">
          <Combobox
            id="historial-partida"
            label="Filtrar por partida"
            hideLabel
            size="sm"
            placeholder={elegidas.length > 0 ? "Agregar otra partida…" : "Filtrar por partida…"}
            search={search}
            value={null}
            onChange={(option) => {
              if (option) router.push(hrefHistorialDroga(baseHref, [...seleccionadas, option.value]), { scroll: false });
            }}
          />
        </div>
      ) : null}

      {elegidas.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Partidas seleccionadas">
          {elegidas.map((partida) => {
            const etiqueta = etiquetaPartidaOpcion(partida);
            return (
              <span key={partida.id} className="chip">
                <strong>{etiqueta}</strong>
                <Link
                  href={hrefHistorialDroga(
                    baseHref,
                    seleccionadas.filter((id) => id !== partida.id),
                  )}
                  scroll={false}
                  className="chip-remove"
                  aria-label={`Quitar filtro ${etiqueta}`}
                >
                  <X className="size-3" aria-hidden />
                </Link>
              </span>
            );
          })}
          {elegidas.length > 1 ? (
            <Link href={baseHref} scroll={false} className="btn btn-ghost btn-sm">
              Limpiar
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
