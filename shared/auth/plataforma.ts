/** Public platform-session facade over `modules/auth` (openspec/specs/plataforma/spec.md). */
export { requireSuperAdmin, superAdminActual, logoutPlataforma } from "@/modules/auth/application/require-superadmin";
export { writePlataformaCookie, clearPlataformaCookie, PLATAFORMA_COOKIE_NAME } from "@/modules/auth/infrastructure/cookie-store";
export { PLATAFORMA_PATH } from "@/modules/auth/domain/cookie-policy";
export type { SuperAdminSession } from "@/modules/auth/domain/session-plataforma";
