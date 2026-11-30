/**
 * Pacientes recurrentes read (openspec/specs/pacientes-recurrentes/spec.md). Ley 25.326: never log paciente fields.
 * Use explicit `select` everywhere (never `include` or bare `findMany`): `prisma/schema.prisma` declares
 * dropped `receta_fisica_recibida*` columns that fail at runtime if selected.
 */
import type { Prisma } from "@/generated/prisma/client";
import { ordenarComponentes } from "@/modules/elaboracion/domain/orden-componentes";
import { inicioVentanaRecurrentes } from "../domain/recurrentes";
import type { ItemRecurrenteCrudo, RecurrentesCrudos } from "../domain/recurrentes";
import { simboloParaMostrar } from "@/modules/elaboracion/domain/concentracion";

const SELECT_TENANT = { zonaHoraria: true, nombreFantasia: true, razonSocial: true } as const;

const SELECT_ITEM = {
  id: true,
  descripcion: true,
  formaFarmaceutica: true,
  duracionTratamientoDias: true,
  componentes: {
    select: {
      drogaId: true,
      cantidad: true,
      unidadMedidaId: true,
      modoExpresion: true,
      posicion: true,
      droga: { select: { nombre: true } },
      unidadMedida: { select: { simbolo: true } },
      unidadReferencia: { select: { simbolo: true } },
    },
  },
  receta: {
    select: {
      id: true,
      fechaIngreso: true,
      estado: true,
      paciente: {
        select: { id: true, nombre: true, apellido: true, telefono: true, aceptaRecordatoriosWhatsapp: true, fechaBaja: true },
      },
    },
  },
} as const satisfies Prisma.ItemRecetaSelect;

export async function getRecurrentesCrudos(tx: Prisma.TransactionClient, tenantId: string, ahora: Date): Promise<RecurrentesCrudos> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: SELECT_TENANT });
  const desde = inicioVentanaRecurrentes(ahora, tenant.zonaHoraria);

  const rows = await tx.itemReceta.findMany({
    where: {
      tenantId,
      receta: {
        is: {
          tenantId,
          estado: { not: "ANULADA" },
          fechaIngreso: { gte: desde },
          paciente: { is: { tenantId, fechaBaja: null } },
        },
      },
    },
    orderBy: { id: "asc" },
    select: SELECT_ITEM,
  });

  const items: ItemRecurrenteCrudo[] = rows.map((r) => ({
    id: r.id,
    descripcion: r.descripcion,
    formaFarmaceutica: r.formaFarmaceutica,
    duracionTratamientoDias: r.duracionTratamientoDias,
    componentes: ordenarComponentes(
      r.componentes.map((c) => ({
        drogaId: c.drogaId,
        drogaNombre: c.droga.nombre,
        cantidad: c.cantidad === null ? null : c.cantidad.toString(),
        unidadMedidaId: c.unidadMedidaId,
        unidadSimbolo: simboloParaMostrar(c.modoExpresion, c.unidadMedida.simbolo, c.unidadReferencia?.simbolo ?? null),
        modoExpresion: c.modoExpresion,
        posicion: c.posicion,
      })),
    ),
    receta: { id: r.receta.id, fechaIngreso: r.receta.fechaIngreso, estado: r.receta.estado },
    paciente: r.receta.paciente,
  }));

  return { zonaHoraria: tenant.zonaHoraria, farmaciaNombre: tenant.nombreFantasia?.trim() || tenant.razonSocial, items };
}
