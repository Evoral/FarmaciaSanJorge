/** Quiet hint after canonical name when matched via a synonym (openspec/specs/sinonimos-droga/spec.md). */
export function SinonimoHint({ sinonimo }: { sinonimo?: string | null }) {
  if (!sinonimo) return null;
  return (
    <span className="ml-1.5 text-xs font-normal text-zinc-400" title="Sinónimo">
      <span aria-hidden>≈ {sinonimo}</span>
      <span className="sr-only">, también conocido como {sinonimo}</span>
    </span>
  );
}

/** Reverse hint when a droga was picked via a synonym (openspec/specs/sinonimos-droga/spec.md). */
export function NombrePrincipalHint({ nombre }: { nombre?: string | null }) {
  if (!nombre) return null;
  return (
    <span className="ml-1.5 text-xs font-normal text-zinc-400" title={`Nombre principal: ${nombre}`}>
      <span aria-hidden>≈ {nombre}</span>
      <span className="sr-only">, nombre principal: {nombre}</span>
    </span>
  );
}
