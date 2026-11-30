export type PlataformaActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fields?: string[]; href?: string }
  | { status: "success"; message?: string; tenantId?: string };
