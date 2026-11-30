/**
 * Server-side helper for Server Actions to map caught errors to `{ status: "error" }`
 * via `userMessageFor`, logging diagnostics first and omitting `fields`/`href` when absent.
 */
import { AppError, AuthenticationError, PasosPendientesError, logErrorForDiagnostics, userMessageFor } from "@/shared/errors";
import { rutaDelPaso } from "@/shared/auth/pasos";

export interface ActionErrorState {
  status: "error";
  message: string;
  fields?: string[];
  href?: string;
}

export function actionError(error: unknown, fallback: string): ActionErrorState {
  logErrorForDiagnostics(error, { origen: "server-action" });
  const message = userMessageFor(error, fallback);
  if (error instanceof PasosPendientesError) return { status: "error", message, href: rutaDelPaso(error.paso) };
  if (error instanceof AuthenticationError) return { status: "error", message, href: "/login" };
  if (error instanceof AppError && error.fields && error.fields.length > 0) return { status: "error", message, fields: [...error.fields] };
  return { status: "error", message };
}

export function actionErrorMessage(error: unknown, fallback: string): string {
  return actionError(error, fallback).message;
}
