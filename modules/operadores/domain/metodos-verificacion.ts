import { METODOS_CONFIGURABLES } from "@/modules/auth/domain/verificacion/catalogo";
import type { MetodoVerificacion } from "@/modules/auth/domain/verificacion/metodo";

export interface MetodoVerificacionConfig {
  metodo: MetodoVerificacion;
  etiqueta: string;
  siempreHabilitado: boolean;
  habilitado: boolean;
}

export function ordenarMetodosVerificacion(metodos: readonly string[]): MetodoVerificacion[] {
  const elegidos = new Set(metodos);
  return METODOS_CONFIGURABLES.filter((metodo) => elegidos.has(metodo));
}

export function diferenciaMetodosVerificacion(
  antes: readonly MetodoVerificacion[],
  despues: readonly MetodoVerificacion[],
): { activados: MetodoVerificacion[]; desactivados: MetodoVerificacion[] } {
  const previos = new Set(antes);
  const nuevos = new Set(despues);
  return {
    activados: despues.filter((metodo) => !previos.has(metodo)),
    desactivados: antes.filter((metodo) => !nuevos.has(metodo)),
  };
}
