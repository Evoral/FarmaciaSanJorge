/**
 * First step of PDF import (openspec/specs/importacion-receta-pdf/spec.md): no fallback to PDF text if RCTA link/fetch fails
 * (PDF only supplies the anonymized paciente name; MisRx PDFs use their embedded QR token).
 * Extraction and external fetch run in `prepare` outside any tx; PDF bytes stay in memory and are never logged.
 */
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { defineQuery } from "@/shared/usecase";
import { DomainError, ValidationError } from "@/shared/errors";
import { normalizarMatricula } from "@/modules/medicos/domain/medico";
import { MAX_PDF_PAGINAS, validarArchivoRecetaPdf } from "../domain/archivo-receta-pdf";
import { MENSAJES_LECTURA_PDF_MISRX, tokenMisrxDe } from "../domain/receta-misrx";
import { leerQrsDePdf } from "../infrastructure/receta-pdf-qr.server";
import { leerRecetaMisrx } from "./lectura-misrx";
import { parsearRecetaPdf } from "../domain/receta-pdf-parser";
import { hashDeLinksPdf, MENSAJES_LECTURA_PDF } from "../domain/receta-qr";
import { conNombrePacienteDelPdf } from "../domain/receta-rcta-json";
import { leerRecetaRcta } from "./lectura-rcta";
import type { AdvertenciaParser, BorradorReceta } from "../domain/borrador-receta";
import { motivoRecetaImportadaNoVigente } from "../domain/receta";
import { jornadaActualTenant } from "../infrastructure/referencias-repository";
import {
  CAMPOS_MEDICO_IMPORTABLES,
  CAMPOS_PACIENTE_IMPORTABLES,
  MENSAJE_PACIENTE_DADO_DE_BAJA,
  acotarAvisos,
  advertenciasDeDiferencias,
  calcularCompletado,
  diferenciaDeNombre,
  mensajeRecetaYaImportada,
  normalizarTextoDroga,
  resolverDroga,
  resolverUnidad,
} from "../domain/importacion-receta";
import type {
  AdvertenciaImportacion,
  ComponenteVistaPrevia,
  FuenteImportacion,
  MedicoVistaPrevia,
  PacienteVistaPrevia,
  VistaPreviaImportacion,
} from "../domain/importacion-receta";
import { extraerTextoRecetaPdf } from "../infrastructure/receta-pdf.server";
import {
  buscarMedicoVigentePorMatricula,
  buscarPacientePorIdentificacion,
  buscarRecetaImportada,
  listAliasesVigentes,
  listDrogasVigentesParaMatch,
  listUnidadesVigentesParaMatch,
} from "../infrastructure/importacion-repository";

export type { VistaPreviaImportacion };

/** `archivo` is checked by `validarArchivoRecetaPdf` instead of zod to preserve spec validation order and messages. */
const leerRecetaPdfInput = z.object({ archivo: z.unknown() });

export function datosPacientePdf(borrador: BorradorReceta) {
  const p = borrador.paciente;
  return { dni: p.dni, cuil: p.cuil, sexo: p.sexo, fechaNacimiento: p.fechaNacimiento, nroCredencial: p.nroCredencial };
}

export function datosMedicoPdf(borrador: BorradorReceta) {
  const m = borrador.medico;
  return { especialidad: m.especialidad, telefono: m.telefono, direccionRegistrada: m.direccionRegistrada, email: m.email };
}

export async function construirVistaPrevia(
  tx: Prisma.TransactionClient,
  tenantId: string,
  borrador: BorradorReceta,
  advertenciasParser: readonly AdvertenciaParser[],
  fuente: FuenteImportacion,
): Promise<VistaPreviaImportacion> {
  const numeroExistente = await buscarRecetaImportada(tx, tenantId, borrador.emisor, borrador.nroRecetaEmisor);
  if (numeroExistente !== null) throw new DomainError(mensajeRecetaYaImportada(numeroExistente));

  if (borrador.fechaPrescripcion !== null) {
    const jornadaActual = await jornadaActualTenant(tx, tenantId);
    const motivo = motivoRecetaImportadaNoVigente(borrador.fechaPrescripcion, borrador.fechaValidaDesde, jornadaActual);
    if (motivo !== null) throw new DomainError(motivo);
  }

  const advertencias: AdvertenciaImportacion[] = [...advertenciasParser];

  const pacienteExistente = await buscarPacientePorIdentificacion(tx, tenantId, borrador.paciente.cuil, borrador.paciente.dni);
  let paciente: PacienteVistaPrevia = { existente: null, completar: [], diferencias: [] };
  if (pacienteExistente) {
    const completado = calcularCompletado(CAMPOS_PACIENTE_IMPORTABLES, pacienteExistente, datosPacientePdf(borrador));
    const nombre = diferenciaDeNombre(pacienteExistente, borrador.paciente.nombre?.nombreCompleto ?? null);
    paciente = {
      existente: {
        id: pacienteExistente.id,
        nombre: pacienteExistente.nombre,
        apellido: pacienteExistente.apellido,
        dadoDeBaja: pacienteExistente.fechaBaja !== null,
        domicilio: pacienteExistente.domicilio,
        domicilioEntrega: pacienteExistente.domicilioEntrega,
      },
      completar: completado.completar,
      diferencias: nombre ? [nombre, ...completado.diferencias] : completado.diferencias,
    };
    if (pacienteExistente.fechaBaja !== null) advertencias.push({ codigo: "PACIENTE_DADO_DE_BAJA", mensaje: MENSAJE_PACIENTE_DADO_DE_BAJA });
    advertencias.push(...advertenciasDeDiferencias("paciente", paciente.diferencias));
  }

  let medico: MedicoVistaPrevia = { existente: null, completar: [], diferencias: [] };
  const { matricula, matriculaJurisdiccion } = borrador.medico;
  const medicoExistente =
    matricula && matriculaJurisdiccion ? await buscarMedicoVigentePorMatricula(tx, tenantId, matriculaJurisdiccion, normalizarMatricula(matricula)) : null;
  if (medicoExistente) {
    const completado = calcularCompletado(CAMPOS_MEDICO_IMPORTABLES, medicoExistente, datosMedicoPdf(borrador));
    const nombre = diferenciaDeNombre(medicoExistente, borrador.medico.nombre?.nombreCompleto ?? null);
    medico = {
      existente: { id: medicoExistente.id, nombre: medicoExistente.nombre, apellido: medicoExistente.apellido, matricula: medicoExistente.matricula },
      completar: completado.completar,
      diferencias: nombre ? [nombre, ...completado.diferencias] : completado.diferencias,
    };
    advertencias.push(...advertenciasDeDiferencias("médico", medico.diferencias));
  }

  const textos = borrador.items.flatMap((item) => item.componentes.map((c) => normalizarTextoDroga(c.drogaTexto)));
  const [aliases, drogas, unidades] = [
    await listAliasesVigentes(tx, tenantId, textos),
    await listDrogasVigentesParaMatch(tx, tenantId),
    await listUnidadesVigentesParaMatch(tx),
  ];
  const nombrePorId = new Map(drogas.map((d) => [d.id, d.nombre]));
  const seDosificaEnUiPorId = new Map(drogas.map((d) => [d.id, d.seDosificaEnUi ?? false]));
  const componentes: ComponenteVistaPrevia[][] = borrador.items.map((item) =>
    item.componentes.map((c) => {
      const droga = resolverDroga(c.drogaTexto, aliases, drogas);
      const unidad = resolverUnidad(c.unidadTexto, unidades);
      if (!droga) {
        advertencias.push({ codigo: "DROGA_SIN_MATCH", mensaje: `No se encontró la droga «${c.drogaTexto}» en el catálogo.`, texto: c.drogaTexto });
      }
      if (!unidad) {
        advertencias.push({ codigo: "UNIDAD_SIN_MATCH", mensaje: `No se reconoció la unidad «${c.unidadTexto}» de «${c.drogaTexto}».`, texto: c.unidadTexto });
      }
      return {
        drogaId: droga?.drogaId ?? null,
        drogaNombre: droga ? (nombrePorId.get(droga.drogaId) ?? null) : null,
        via: droga?.via ?? null,
        drogaAliasId: droga?.aliasId ?? null,
        sinonimo: droga?.sinonimo ?? null,
        unidadMedidaId: unidad?.id ?? null,
        ...(droga && seDosificaEnUiPorId.get(droga.drogaId) ? { seDosificaEnUi: true } : {}),
      };
    }),
  );

  return { fuente, borrador, advertencias, paciente, medico, componentes };
}

export const leerRecetaPdfQuery = defineQuery({
  name: "recetas.importar.leer",
  permiso: "recetas.crear",
  input: leerRecetaPdfInput,
  prepare: async ({ input }) => {
    const bytes = await validarArchivoRecetaPdf(input.archivo);
    const pdf = await extraerTextoRecetaPdf(bytes);
    const hash = hashDeLinksPdf(pdf.links);
    if (hash === null) {
      // MisRx: its PDF is one image with no text or link, so the token comes from the QR printed in it.
      const token = tokenMisrxDe(pdf.links.map((l) => l.uri)) ?? tokenMisrxDe(await leerQrsDePdf(bytes, MAX_PDF_PAGINAS));
      if (token !== null) return leerRecetaMisrx(token, MENSAJES_LECTURA_PDF_MISRX);
      throw new ValidationError(MENSAJES_LECTURA_PDF.SIN_LINK);
    }
    const lectura = await leerRecetaRcta(hash, MENSAJES_LECTURA_PDF);
    const texto = parsearRecetaPdf(pdf);
    return conNombrePacienteDelPdf(lectura, texto.ok ? texto.borrador.paciente.nombre : null);
  },
  handler: async ({ tx, session, prepared }): Promise<VistaPreviaImportacion> => {
    const vista = await construirVistaPrevia(tx, session.tenantId, prepared.borrador, prepared.advertencias, "PDF");
    return { ...vista, advertencias: acotarAvisos(vista.advertencias) };
  },
});

export async function leerRecetaPdf(archivo: unknown): Promise<VistaPreviaImportacion> {
  return leerRecetaPdfQuery.execute({ archivo });
}
