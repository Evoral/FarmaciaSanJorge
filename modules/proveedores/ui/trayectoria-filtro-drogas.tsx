"use client";

/**
 * Droga filter (openspec/specs/trayectoria-proveedor/spec.md). Resets `page` on every
 * change and derives options/selection from server-validated data, never the raw URL.
 */
import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { Combobox, filtrarOpciones } from "@/shared/ui/combobox";
import type { DrogaOpcion } from "../domain/trayectoria";

export interface TrayectoriaFiltroDrogasProps {
  elegidas: readonly DrogaOpcion[];
  restantes: readonly DrogaOpcion[];
  baseHref: string;
  sinonimos?: Readonly<Record<string, readonly string[]>>;
}

function hrefConDrogas(baseHref: string, ids: readonly string[]): string {
  const qs = new URLSearchParams();
  for (const id of ids) qs.append("droga", id);
  const query = qs.toString();
  return query ? `${baseHref}?${query}` : baseHref;
}

export function TrayectoriaFiltroDrogas({ elegidas, restantes, baseHref, sinonimos }: TrayectoriaFiltroDrogasProps) {
  const router = useRouter();
  const seleccionadas = elegidas.map((d) => d.id);
  const search = useMemo(() => filtrarOpciones(restantes.map((d) => ({ value: d.id, label: d.nombre, sinonimos: sinonimos?.[d.id] }))), [restantes, sinonimos]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {restantes.length > 0 ? (
        <div className="w-full min-w-0 sm:w-72">
          <Combobox
            id="trayectoria-droga"
            label="Filtrar por droga"
            hideLabel
            size="sm"
            placeholder={elegidas.length > 0 ? "Agregar otra droga…" : "Filtrar por droga…"}
            search={search}
            value={null}
            onChange={(option) => {
              if (option) router.push(hrefConDrogas(baseHref, [...seleccionadas, option.value]), { scroll: false });
            }}
          />
        </div>
      ) : null}

      {elegidas.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Drogas seleccionadas">
          {elegidas.map((droga) => (
            <span key={droga.id} className="chip">
              <strong>{droga.nombre}</strong>
              <Link
                href={hrefConDrogas(
                  baseHref,
                  seleccionadas.filter((id) => id !== droga.id),
                )}
                scroll={false}
                className="chip-remove"
                aria-label={`Quitar filtro ${droga.nombre}`}
              >
                <X className="size-3" aria-hidden />
              </Link>
            </span>
          ))}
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
