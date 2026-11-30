import { PERMISOS_CON_PIN_CONFIGURABLES, type Permiso } from "@/modules/auth/domain/permisos";

export interface AccionConPin {
  codigo: Permiso;
  descripcion: string;
  pidePin: boolean;
}

export function ordenarAccionesConPin(codigos: readonly string[]): Permiso[] {
  const elegidos = new Set(codigos);
  return PERMISOS_CON_PIN_CONFIGURABLES.filter((codigo) => elegidos.has(codigo));
}

export function diferenciaAccionesConPin(antes: readonly Permiso[], despues: readonly Permiso[]): { activadas: Permiso[]; desactivadas: Permiso[] } {
  const previos = new Set(antes);
  const nuevos = new Set(despues);
  return { activadas: despues.filter((codigo) => !previos.has(codigo)), desactivadas: antes.filter((codigo) => !nuevos.has(codigo)) };
}
