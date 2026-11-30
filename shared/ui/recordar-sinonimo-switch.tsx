/** Switch to persist an imported text as a droga synonym (openspec/specs/sinonimos-droga/spec.md). */
export function RecordarSinonimoSwitch({
  texto,
  drogaNombre,
  checked,
  onChange,
  disabled = false,
  className = "",
}: {
  texto: string;
  drogaNombre?: string | null;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label className={`toggle-switch min-h-0 items-start text-[0.8125rem] text-zinc-700 ${className}`}>
      <input type="checkbox" role="switch" className="mt-0.5" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        Guardar «{texto}» como otro nombre de {drogaNombre ? <strong className="font-medium">{drogaNombre}</strong> : "la droga elegida"}
        <span className="mt-0.5 block text-xs text-zinc-500">
          Las próximas listas, facturas y recetas que digan «{texto}» se van a asociar solas a esta droga. Apagalo si la
          asociación es solo por esta vez.
        </span>
      </span>
    </label>
  );
}
