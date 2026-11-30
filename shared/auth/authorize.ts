/** Public authorization facade over `modules/auth` so `shared/usecase.ts` does not import `modules/*` directly. */
export { authorize, can } from "@/modules/auth/domain/authorize";
export { PERMISO_CODES, isPermiso } from "@/modules/auth/domain/permisos";
export type { Permiso } from "@/modules/auth/domain/permisos";
