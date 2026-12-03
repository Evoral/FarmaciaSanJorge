import type { Prisma } from "@/generated/prisma/client";
import { PERMISOS_CON_PIN_CONFIGURABLES, esPermisoConPinConfigurable, type Permiso } from "@/modules/auth/domain/permisos";
import {
  METODOS,
  METODOS_CONFIGURABLES,
  METODOS_VERIFICACION,
  esMetodoConfigurable,
} from "@/modules/auth/domain/verificacion/catalogo";
import type { MetodoVerificacion } from "@/modules/auth/domain/verificacion/metodo";
import type { AccionConPin } from "../domain/acciones-con-pin";
import type { MetodoVerificacionConfig } from "../domain/metodos-verificacion";

export async function listAccionesConPin(tx: Prisma.TransactionClient, tenantId: string): Promise<AccionConPin[]> {
  const [permisos, activas] = await Promise.all([
    tx.permiso.findMany({ where: { codigo: { in: [...PERMISOS_CON_PIN_CONFIGURABLES] } }, select: { codigo: true, descripcion: true } }),
    tx.accionConPin.findMany({ where: { tenantId }, select: { permiso: { select: { codigo: true } } } }),
  ]);
  const descripciones = new Map(permisos.map((permiso) => [permiso.codigo, permiso.descripcion]));
  const conPin = new Set(activas.map((fila) => fila.permiso.codigo));
  return PERMISOS_CON_PIN_CONFIGURABLES.map((codigo) => ({ codigo, descripcion: descripciones.get(codigo) ?? codigo, pidePin: conPin.has(codigo) }));
}

export async function getCodigosConPin(tx: Prisma.TransactionClient, tenantId: string): Promise<Permiso[]> {
  const activas = await tx.accionConPin.findMany({ where: { tenantId }, select: { permiso: { select: { codigo: true } } } });
  const conPin = new Set(activas.map((fila) => fila.permiso.codigo));
  return PERMISOS_CON_PIN_CONFIGURABLES.filter((codigo) => conPin.has(codigo));
}

export async function replaceAccionesConPin(tx: Prisma.TransactionClient, tenantId: string, codigos: readonly Permiso[]): Promise<void> {
  const permisos = await tx.permiso.findMany({ where: { codigo: { in: codigos.filter(esPermisoConPinConfigurable) } }, select: { id: true } });
  await tx.accionConPin.deleteMany({ where: { tenantId } });
  if (permisos.length > 0) {
    await tx.accionConPin.createMany({ data: permisos.map((permiso) => ({ tenantId, permisoId: permiso.id })) });
  }
}

export async function lockMetodosHabilitados(tx: Prisma.TransactionClient, tenantId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('fsj.metodo_verificacion_habilitado:' || ${tenantId}))`;
}

export async function listMetodosVerificacion(tx: Prisma.TransactionClient, tenantId: string): Promise<MetodoVerificacionConfig[]> {
  const filas = await tx.metodoVerificacionHabilitado.findMany({ where: { tenantId }, select: { metodo: true } });
  const habilitados = new Set(filas.map((fila) => fila.metodo));
  return METODOS_VERIFICACION.map((metodo) => ({
    metodo,
    etiqueta: METODOS[metodo].etiqueta,
    siempreHabilitado: METODOS[metodo].siempreHabilitado,
    habilitado: METODOS[metodo].siempreHabilitado || habilitados.has(metodo),
  }));
}

export async function getMetodosHabilitados(tx: Prisma.TransactionClient, tenantId: string): Promise<MetodoVerificacion[]> {
  const filas = await tx.metodoVerificacionHabilitado.findMany({ where: { tenantId }, select: { metodo: true } });
  const habilitados = new Set(filas.map((fila) => fila.metodo));
  return METODOS_CONFIGURABLES.filter((metodo) => habilitados.has(metodo));
}

export async function replaceMetodosHabilitados(
  tx: Prisma.TransactionClient,
  tenantId: string,
  metodos: readonly MetodoVerificacion[],
): Promise<void> {
  const configurables = metodos.filter(esMetodoConfigurable);
  await tx.metodoVerificacionHabilitado.deleteMany({ where: { tenantId } });
  if (configurables.length > 0) {
    await tx.metodoVerificacionHabilitado.createMany({
      data: configurables.map((metodo) => ({ tenantId, metodo })),
    });
  }
}
