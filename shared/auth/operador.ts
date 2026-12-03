/**
 * Public facade over `modules/auth` for verifying a shared-session operador
 * (openspec/specs/cuentas-de-sector/spec.md), keeping `shared/usecase.ts`
 * decoupled from `modules/*`.
 */
export { verificarOperadorEnTx } from "@/modules/auth/application/verificacion/verificar-operador";
export type { OperadorVerificado, VerificacionDeOperador } from "@/modules/auth/application/verificacion/verificar-operador";
export type { MetodoVerificacion } from "@/modules/auth/domain/verificacion/metodo";
