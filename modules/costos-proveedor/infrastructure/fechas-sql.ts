export function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** UTC midnight `Date` for Prisma `date` columns. */
export function fechaADate(value: string): Date {
  return new Date(`${value}T00:00:00Z`);
}
