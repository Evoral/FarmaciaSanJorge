/**
 * Focus-recovery guard for QR readings: camera scans never steal focus (would open mobile keyboard over preview),
 * and errors only reclaim focus when the user has not moved to another field outside the panel.
 */
export function debeRecuperarFoco({
  status,
  activo,
  cuerpo,
  panel,
  origen = "teclado",
}: {
  status: "error" | "success";
  activo: unknown;
  cuerpo: unknown;
  panel: { contains(nodo: never): boolean } | null;
  origen?: "camara" | "teclado";
}): boolean {
  if (origen === "camara") return false;
  if (status === "success") return true;
  if (activo === null || activo === undefined || activo === cuerpo) return true;
  return panel?.contains(activo as never) ?? false;
}
