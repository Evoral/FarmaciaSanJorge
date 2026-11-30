/**
 * Keyset cursor over `(ocurridoEn, id)`: both fields are needed because fast
 * transactions can share the same `ocurrido_en` millisecond. Not a security
 * boundary (RLS and `auditoria.ver` enforce scope), just validated as untrusted input.
 */
import { ValidationError } from "@/shared/errors";

export interface AuditoriaCursor {
  ocurridoEn: Date;
  id: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeCursor(cursor: AuditoriaCursor): string {
  const payload = JSON.stringify({ ocurridoEn: cursor.ocurridoEn.toISOString(), id: cursor.id });
  return Buffer.from(payload, "utf8").toString("base64url");
}

export function decodeCursor(raw: string): AuditoriaCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw new ValidationError("Cursor de paginación inválido.");
  }

  if (typeof parsed !== "object" || parsed === null) {
    throw new ValidationError("Cursor de paginación inválido.");
  }

  const { ocurridoEn, id } = parsed as Record<string, unknown>;
  if (typeof ocurridoEn !== "string" || typeof id !== "string") {
    throw new ValidationError("Cursor de paginación inválido.");
  }

  const date = new Date(ocurridoEn);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError("Cursor de paginación inválido.");
  }
  if (!UUID_PATTERN.test(id)) {
    throw new ValidationError("Cursor de paginación inválido.");
  }

  return { ocurridoEn: date, id };
}
