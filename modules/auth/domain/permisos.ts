/**
 * Single source of truth for permission codes and categories (kept in sync with `fsj.permiso` by `tests/db/auth-permisos.test.ts`).
 * Categories: `operativo` (regulated pharmacy acts; never implicitly held by ADMINISTRADOR), `consulta`, `gestion`, `sistema` (never granted via roles).
 * Adding a permiso: see openspec/specs/roles-personalizables/spec.md.
 */
export type CategoriaPermiso = "operativo" | "consulta" | "gestion" | "sistema";

export const CATEGORIAS_PERMISO = ["operativo", "consulta", "gestion", "sistema"] as const satisfies readonly CategoriaPermiso[];

export const PERMISO_CATALOGO = {
  "auth.login": "consulta",
  "auth.logout": "consulta",
  "auth.password.cambiar": "consulta",
  "auth.activar": "sistema",
  "usuarios.listar": "gestion",
  "usuarios.ver": "gestion",
  "usuarios.crear": "gestion",
  "usuarios.editar": "gestion",
  "usuarios.roles.modificar": "gestion",
  "usuarios.suspender": "gestion",
  "usuarios.reactivar": "gestion",
  "usuarios.baja": "gestion",
  "usuarios.credencial.restablecer": "gestion",
  "usuarios.auditoria.ver": "gestion",
  "dt.designar": "gestion",
  "dt.cesar": "gestion",
  "roles.ver": "gestion",
  "roles.gestionar": "gestion",
  "config.ver": "gestion",
  "config.editar": "gestion",
  "unidades.crear": "gestion",
  "unidades.editar": "gestion",
  "unidades.baja": "gestion",
  "drogas.crear": "gestion",
  "drogas.editar": "gestion",
  "drogas.baja": "gestion",
  "drogas.reactivar": "gestion",
  "proveedores.gestionar": "gestion",
  "medicos.gestionar": "gestion",
  "pacientes.gestionar": "gestion",
  "precios.reglas.editar": "gestion",
  // openspec/specs/costos-proveedor/spec.md
  "costos.proveedor.gestionar": "gestion",
  // openspec/specs/envios-repartidores/spec.md -- not a PIN action.
  "repartidores.gestionar": "gestion",
  "stock.ver": "consulta",
  "stock.valorizado.ver": "consulta",
  "stock.partida.ingresar": "operativo",
  // Corrects cost (money), not quantity: no stock movement.
  "stock.partida.costo.corregir": "gestion",
  // Corrects declared purity (potency) for future preparations only: no stock movement.
  "stock.partida.potencia.corregir": "gestion",
  "stock.ajuste.registrar": "operativo",
  "stock.ajuste.autorizar": "operativo",
  // openspec/changes/lotes-elaborados
  "stock.lote.elaborar": "operativo",
  // openspec/changes/planilla-existencia-inicial -- not a PIN action.
  "stock.relevamiento.editar": "operativo",
  "recetas.crear": "operativo",
  "recetas.editar": "operativo",
  "recetas.anular": "operativo",
  "fichas.generar": "operativo",
  "fichas.imprimir": "consulta",
  "cotizaciones.calcular": "operativo",
  "cotizaciones.ver": "consulta",
  "cotizaciones.costo.ver": "consulta",
  "preparaciones.iniciar": "operativo",
  "preparaciones.descartar": "operativo",
  "preparaciones.confirmar": "operativo",
  "etiquetas.generar": "operativo",
  "etiquetas.imprimir": "consulta",
  "libro.ver": "consulta",
  "libro.exportar": "consulta",
  "libro.anulacion.solicitar": "operativo",
  "libro.anulacion.autorizar": "operativo",
  "cierres.ver": "consulta",
  "cierres.reporte": "consulta",
  "cierres.firmar": "operativo",
  "cierres.imprimir": "consulta",
  "cierres.folio.corregir": "operativo",
  "libros.crear": "operativo",
  "libros.cerrar": "operativo",
  // Platform operator is a superadmin outside every tenant and has no permisos.
  "entregas.registrar": "operativo",
  "archivo.lotes.gestionar": "operativo",
  "archivo.destruccion.gestionar": "operativo",
  "reportes.ver": "consulta",
  "reportes.usuarios": "consulta",
  "reportes.auditoria": "consulta",
  "auditoria.ver": "consulta",
  // openspec/changes/chat-ayuda/specs/chat-ayuda/spec.md
  "ayuda.consultar": "consulta",
} as const satisfies Readonly<Record<string, CategoriaPermiso>>;

/** Permission code union (distinct from Prisma's `Permiso` row type; alias one when importing both). */
export type Permiso = keyof typeof PERMISO_CATALOGO;

export const PERMISO_CODES: readonly Permiso[] = Object.keys(PERMISO_CATALOGO) as Permiso[];

const PERMISO_SET: ReadonlySet<string> = new Set(PERMISO_CODES);

export function isPermiso(value: string): value is Permiso {
  return PERMISO_SET.has(value);
}

export function categoriaDePermiso(permiso: Permiso): CategoriaPermiso {
  return PERMISO_CATALOGO[permiso];
}

export function esPermisoOperativo(permiso: Permiso): boolean {
  return PERMISO_CATALOGO[permiso] === "operativo";
}

export const PERMISOS_FUERA_DE_ROLES: readonly Permiso[] = PERMISO_CODES.filter((codigo) => PERMISO_CATALOGO[codigo] === "sistema");

export const PERMISOS_ASIGNABLES_A_ROLES: readonly Permiso[] = PERMISO_CODES.filter((codigo) => PERMISO_CATALOGO[codigo] !== "sistema");

export const PERMISOS_OPERATIVOS: readonly Permiso[] = PERMISO_CODES.filter((codigo) => PERMISO_CATALOGO[codigo] === "operativo");

/** Effective set of the locked ADMINISTRADOR role (`rol.es_administrador`): all `consulta` and `gestion` permisos, never `operativo` or `sistema`. */
export const PERMISOS_DE_ADMINISTRADOR: readonly Permiso[] = PERMISO_CODES.filter((codigo) => {
  const categoria = PERMISO_CATALOGO[codigo];
  return categoria === "consulta" || categoria === "gestion";
});

export function esPermisoAsignableARol(value: string): value is Permiso {
  return isPermiso(value) && PERMISO_CATALOGO[value] !== "sistema";
}

/** Included in every role on write so custom-role users can always log out, re-authenticate (`auth.login`), and change their password. */
export const PERMISOS_BASE_DE_ROL = ["auth.login", "auth.logout", "auth.password.cambiar"] as const satisfies readonly Permiso[];

/** Permisos a cuenta de sector (`usuario.es_sector`, openspec/specs/cuentas-de-sector/spec.md) never holds regardless of its roles; subtracted by `permisosEfectivos`. */
export const PERMISOS_VEDADOS_A_SECTOR = [
  "usuarios.crear",
  "usuarios.editar",
  "usuarios.roles.modificar",
  "usuarios.suspender",
  "usuarios.reactivar",
  "usuarios.baja",
  "usuarios.credencial.restablecer",
  "dt.designar",
  "dt.cesar",
  "roles.gestionar",
  "config.editar",
  "stock.ajuste.autorizar",
  "libro.anulacion.autorizar",
  "cierres.firmar",
  "cierres.folio.corregir",
  "libros.crear",
  "libros.cerrar",
  "archivo.destruccion.gestionar",
] as const satisfies readonly Permiso[];

/** Acciones a farmacia can toggle "pide PIN" on (`fsj.accion_con_pin`, openspec/specs/cuentas-de-sector/spec.md); their Server Actions use `conOperador`. */
export const PERMISOS_CON_PIN_CONFIGURABLES = [
  "drogas.crear",
  "drogas.editar",
  "drogas.baja",
  "drogas.reactivar",
  "stock.partida.ingresar",
  "stock.ajuste.registrar",
  "stock.lote.elaborar",
  "recetas.crear",
  "recetas.editar",
  "fichas.generar",
  "preparaciones.iniciar",
  "preparaciones.descartar",
  "preparaciones.confirmar",
  "etiquetas.generar",
  "entregas.registrar",
] as const satisfies readonly Permiso[];

/** Acciones that always require an empleado's PIN in a cuenta de sector (irreversible acts like `recetas.anular`), regardless of `fsj.accion_con_pin`. */
export const PERMISOS_CON_PIN_SIEMPRE = ["recetas.anular"] as const satisfies readonly Permiso[];

/** Default PIN-required acciones for a new farmacia (mirrors `fsj.seed_acciones_con_pin`): laboratorio/stock/drogas ask for PIN, mostrador does not. */
export const PERMISOS_CON_PIN_POR_DEFECTO = [
  "drogas.crear",
  "drogas.editar",
  "drogas.baja",
  "drogas.reactivar",
  "stock.partida.ingresar",
  "stock.ajuste.registrar",
  "stock.lote.elaborar",
  "fichas.generar",
  "preparaciones.iniciar",
  "preparaciones.descartar",
  "preparaciones.confirmar",
  "etiquetas.generar",
] as const satisfies readonly (typeof PERMISOS_CON_PIN_CONFIGURABLES)[number][];

const CON_PIN_CONFIGURABLES: ReadonlySet<string> = new Set(PERMISOS_CON_PIN_CONFIGURABLES);

export function esPermisoConPinConfigurable(value: string): value is (typeof PERMISOS_CON_PIN_CONFIGURABLES)[number] {
  return CON_PIN_CONFIGURABLES.has(value);
}

export interface RolConPermisos {
  esAdministrador: boolean;
  permisos: readonly string[];
}

/** Union of effective permisos across roles (`esAdministrador` expands to `PERMISOS_DE_ADMINISTRADOR`; unknown codes are dropped; sector accounts exclude `PERMISOS_VEDADOS_A_SECTOR`). */
export function permisosEfectivos(roles: readonly RolConPermisos[], esSector: boolean): Set<Permiso> {
  const permisos = new Set<Permiso>();
  for (const rol of roles) {
    if (rol.esAdministrador) {
      for (const codigo of PERMISOS_DE_ADMINISTRADOR) permisos.add(codigo);
      continue;
    }
    for (const codigo of rol.permisos) {
      if (isPermiso(codigo)) permisos.add(codigo);
    }
  }
  if (esSector) {
    for (const codigo of PERMISOS_VEDADOS_A_SECTOR) permisos.delete(codigo);
  }
  return permisos;
}
