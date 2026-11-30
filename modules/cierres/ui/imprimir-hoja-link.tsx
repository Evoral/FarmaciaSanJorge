"use client";

import type { MouseEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";

/**
 * Opens a blank tab synchronously on click (to avoid popup blockers), fetches the PDF so the page refreshes right
 * after the route marks the impresión (preventing stale "Sin imprimir" / disabled next-day state), and falls back to plain navigation if blocked.
 */
export function ImprimirHojaLink({ cierreId, className, children }: { cierreId: string; className: string; children: ReactNode }) {
  const router = useRouter();
  const href = `/api/cierres/${cierreId}/pdf`;

  function imprimir(event: MouseEvent<HTMLAnchorElement>) {
    const pestana = window.open("", "_blank");
    if (!pestana) {
      window.addEventListener("focus", () => router.refresh(), { once: true });
      return;
    }
    event.preventDefault();
    pestana.document.title = "Generando hoja…";
    pestana.document.body.textContent = "Generando la hoja del libro…";

    fetch(href, { cache: "no-store" })
      .then(async (response) => {
        // An error (permiso, print order...) is shown by the route itself, as with the plain link.
        if (!response.ok) {
          pestana.location.href = href;
          return;
        }
        pestana.location.href = URL.createObjectURL(await response.blob());
      })
      .catch(() => {
        pestana.location.href = href;
      })
      .finally(() => router.refresh());
  }

  return (
    <a href={href} target="_blank" rel="noopener" className={className} onClick={imprimir}>
      {children}
    </a>
  );
}
