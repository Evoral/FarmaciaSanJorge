import { Prisma } from "@/generated/prisma/client";
import type { EstadoReceta } from "@/generated/prisma/enums";
import { jornadaDe } from "@/shared/time/jornada";
import type { DatosEtiqueta } from "../domain/etiqueta";
import { simboloParaMostrar } from "@/modules/elaboracion/domain/concentracion";
import { listInsumosDePreparacion } from "./insumos-repository";

export interface PreparacionParaEtiqueta extends DatosEtiqueta {
  id: string;
  confirmadaEn: Date;
  preparadaPorNombre: string;
  preparadaPorApellido: string;
  itemDescripcion: string | null;
  pacienteTexto: string;
  medicoTexto: string;
  formulaTexto: string;
  tenantRazonSocial: string;
  tenantNombreFantasia: string | null;
  tenantMatriculaFarmacia: string | null;
  recetaEstado: EstadoReceta;
  /** True when the preparación's SISTEMA asiento was ANULADO or rectificado. */
  asientoSinEfecto: boolean;
}

/** A preparación's SISTEMA asiento is either its legacy per-ítem one or the por-receta one, never both (INV-P04). */
export function asientoSistemaDe<A>(prep: { asientosRecetario: readonly A[]; asientoPreparacion: { asiento: A } | null }): A | undefined {
  return prep.asientosRecetario[0] ?? prep.asientoPreparacion?.asiento;
}

const SELECT_ASIENTO_ETIQUETA = {
  numeroCorrelativo: true,
  pacienteTexto: true,
  medicoTexto: true,
  formulaTexto: true,
  estado: true,
  _count: { select: { rectificativos: true } },
} satisfies Prisma.AsientoRecetarioSelect;

export async function getPreparacionParaEtiqueta(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<PreparacionParaEtiqueta | null> {
  const prep = await tx.preparacion.findUnique({
    where: { id: preparacionId, tenantId },
    select: {
      id: true,
      estado: true,
      confirmadaEn: true,
      fechaVencimiento: true,
      tipoVencimiento: true,
      excipienteTexto: true,
      preparadaPor: { select: { nombre: true, apellido: true } },
      fichaTecnica: {
        select: {
          itemReceta: {
            select: {
              descripcion: true,
              formaFarmaceutica: true,
              cantidadUnidades: true,
              cantidadTotal: true,
              unidadTotal: { select: { simbolo: true } },
              fraccionDosisPorUnidad: true,
              posologia: true,
              componentes: {
                select: {
                  cantidad: true,
                  modoExpresion: true,
                  esPrincipioActivo: true,
                  posicion: true,
                  droga: { select: { nombre: true, tipoControl: true } },
                  drogaAlias: { select: { texto: true } },
                  unidadMedida: { select: { simbolo: true } },
                  unidadReferencia: { select: { simbolo: true } },
                },
              },
              receta: {
                select: {
                  numeroInterno: true,
                  estado: true,
                  medico: { select: { nombre: true, apellido: true, matricula: true, matriculaJurisdiccion: true } },
                },
              },
            },
          },
        },
      },
      asientosRecetario: { where: { origen: "SISTEMA" }, select: SELECT_ASIENTO_ETIQUETA, take: 1 },
      asientoPreparacion: { select: { asiento: { select: SELECT_ASIENTO_ETIQUETA } } },
    },
  });
  if (!prep || prep.estado !== "CONFIRMADA" || !prep.confirmadaEn || !prep.preparadaPor) return null;
  const asiento = asientoSistemaDe(prep);
  if (!asiento) return null; // INV-P04: a CONFIRMADA preparación always has one -- defensive.

  const tenant = await tx.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { razonSocial: true, nombreFantasia: true, matriculaFarmacia: true, domicilio: true, telefonoFijo: true, telefonoCelular: true, zonaHoraria: true },
  });
  const directorTecnico = await getDtTitularParaEtiqueta(tx, tenantId, jornadaDe(prep.confirmadaEn, tenant.zonaHoraria));
  const adicionales = (await listInsumosDePreparacion(tx, tenantId, preparacionId)).filter((i) => i.tipo === "ADICIONAL" && i.clase === "EXCIPIENTE").map((i) => i.texto);

  const item = prep.fichaTecnica.itemReceta;
  const medico = item.receta.medico;
  return {
    id: prep.id,
    confirmadaEn: prep.confirmadaEn,
    preparadaPorNombre: prep.preparadaPor.nombre,
    preparadaPorApellido: prep.preparadaPor.apellido,
    itemDescripcion: item.descripcion,
    formaFarmaceutica: item.formaFarmaceutica,
    cantidadUnidades: item.cantidadUnidades,
    cantidadTotal: item.cantidadTotal === null ? null : item.cantidadTotal.toString(),
    unidadTotalSimbolo: item.unidadTotal?.simbolo ?? null,
    fraccionDosisPorUnidad: item.fraccionDosisPorUnidad.toString(),
    posologia: item.posologia,
    componentes: item.componentes.map((c) => ({
      // Patient label shows the synonym the receta was loaded with (sinonimos-droga R9).
      drogaNombre: c.drogaAlias?.texto ?? c.droga.nombre,
      cantidad: c.cantidad === null ? null : c.cantidad.toString(),
      unidadSimbolo: simboloParaMostrar(c.modoExpresion, c.unidadMedida.simbolo, c.unidadReferencia?.simbolo ?? null),
      modoExpresion: c.modoExpresion,
      esPrincipioActivo: c.esPrincipioActivo,
      esPsicotropico: c.droga.tipoControl === "PSICOTROPICO",
      posicion: c.posicion,
    })),
    recetaNumeroInterno: item.receta.numeroInterno.toString(),
    medicoNombre: medico.nombre,
    medicoApellido: medico.apellido,
    medicoMatricula: medico.matricula,
    medicoJurisdiccion: medico.matriculaJurisdiccion,
    directorTecnico,
    pacienteTexto: asiento.pacienteTexto,
    medicoTexto: asiento.medicoTexto,
    formulaTexto: asiento.formulaTexto,
    asientoNumeroCorrelativo: asiento.numeroCorrelativo.toString(),
    tenantRazonSocial: tenant.razonSocial,
    tenantNombreFantasia: tenant.nombreFantasia,
    tenantMatriculaFarmacia: tenant.matriculaFarmacia,
    tenantDomicilio: tenant.domicilio,
    tenantTelefonoFijo: tenant.telefonoFijo,
    tenantTelefonoCelular: tenant.telefonoCelular,
    fechaVencimiento: prep.fechaVencimiento ? prep.fechaVencimiento.toISOString().slice(0, 10) : null, // @db.Date comes back as UTC midnight.
    tipoVencimiento: prep.tipoVencimiento,
    excipientes: [...(prep.excipienteTexto ? [prep.excipienteTexto] : []), ...adicionales],
    recetaEstado: item.receta.estado,
    asientoSinEfecto: asiento.estado === "ANULADO" || asiento._count.rectificativos > 0,
  };
}

/** Tenant default for "Incluir excipientes en la etiqueta" (off if no row). */
export async function getIncluirExcipientesEnEtiqueta(tx: Prisma.TransactionClient, tenantId: string): Promise<boolean> {
  const row = await tx.etiquetaHoja.findFirst({ where: { tenantId }, select: { incluirExcipientes: true } });
  return row?.incluirExcipientes ?? false;
}

/** Always uses the DT TITULAR (never SUPLENTE, openspec/specs/etiqueta-preparado/spec.md R8) vigente on `jornada`, or current titular. */
export async function getDtTitularParaEtiqueta(
  tx: Prisma.TransactionClient,
  tenantId: string,
  jornada: string,
): Promise<{ nombre: string; apellido: string; matricula: string } | null> {
  const fecha = new Date(`${jornada}T00:00:00.000Z`); // @db.Date columns compare as UTC midnight.
  const select = { matricula: true, usuario: { select: { nombre: true, apellido: true } } } satisfies Prisma.DesignacionDirectorTecnicoSelect;
  const dt =
    (await tx.designacionDirectorTecnico.findFirst({
      where: { tenantId, caracter: "TITULAR", vigenteDesde: { lte: fecha }, OR: [{ vigenteHasta: null }, { vigenteHasta: { gte: fecha } }] },
      orderBy: [{ vigenteDesde: "desc" }],
      select,
    })) ??
    (await tx.designacionDirectorTecnico.findFirst({
      where: { tenantId, caracter: "TITULAR", vigenteHasta: null },
      orderBy: [{ vigenteDesde: "desc" }],
      select,
    }));
  return dt ? { nombre: dt.usuario.nombre, apellido: dt.usuario.apellido, matricula: dt.matricula } : null;
}

export async function getEtiquetaExistente(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<{ id: string } | null> {
  return tx.etiqueta.findUnique({ where: { tenantId_preparacionId: { tenantId, preparacionId } }, select: { id: true } });
}

export async function insertEtiqueta(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string, contenido: string): Promise<{ id: string }> {
  return tx.etiqueta.create({ data: { tenantId, preparacionId, contenido }, select: { id: true } });
}

export interface EtiquetaParaImprimir {
  id: string;
  preparacionId: string;
  contenido: string;
  generadaEn: Date;
  impresa: boolean;
}

export async function getEtiquetaParaImprimir(tx: Prisma.TransactionClient, tenantId: string, preparacionId: string): Promise<EtiquetaParaImprimir | null> {
  return tx.etiqueta.findUnique({
    where: { tenantId_preparacionId: { tenantId, preparacionId } },
    select: { id: true, preparacionId: true, contenido: true, generadaEn: true, impresa: true },
  });
}

export async function marcarEtiquetaImpresa(tx: Prisma.TransactionClient, tenantId: string, id: string, impresaPorId: string): Promise<void> {
  await tx.etiqueta.updateMany({ where: { id, tenantId, impresa: false }, data: { impresa: true, impresaEn: new Date(), impresaPorId } });
}

/** Defined here (infra) so `etiqueta-pdf.ts` can import it without reaching into `application/`. */
export interface EtiquetaParaImprimirDatos extends PreparacionParaEtiqueta {
  etiquetaId: string;
  generadaEn: Date;
  contenido: string;
}
