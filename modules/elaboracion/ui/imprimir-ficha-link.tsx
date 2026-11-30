import { Printer } from "lucide-react";

export function ImprimirFichaLink({
  fichaTecnicaId,
  href,
  className = "btn btn-secondary",
}: {
  fichaTecnicaId: string;
  href?: string;
  className?: string;
}) {
  return (
    <a href={href ?? `/api/fichas-tecnicas/${fichaTecnicaId}/pdf`} target="_blank" rel="noreferrer" className={className}>
      <Printer className="size-4" aria-hidden />
      Imprimir ficha técnica
    </a>
  );
}
