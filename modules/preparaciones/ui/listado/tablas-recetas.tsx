import Link from "next/link";
import { FlaskConical } from "lucide-react";
import type { ListRecetasPendientesOutput } from "@/modules/preparaciones/application/list-recetas-pendientes";
import type { ListRecetasEnCursoOutput } from "@/modules/preparaciones/application/list-recetas-en-curso";
import { hrefToma, resumenItemsPendientes } from "@/modules/preparaciones/domain/toma";
import { TomarRecetaForm } from "@/modules/preparaciones/ui/tomar-receta-form";
import { VerRecetaPendienteDialog } from "@/modules/preparaciones/ui/ver-receta-pendiente-dialog";
import { formatFecha, formatFechaHora } from "@/shared/format/fecha";
import { Avatar } from "@/shared/ui/avatar";
import { CeldaPaciente, CeldaReceta, Th, nombreItem } from "./celdas";

export function TablaPendientes({ result, puedeTomar }: { result: ListRecetasPendientesOutput; puedeTomar: boolean }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <Th>Receta Nº</Th>
            <Th>Ítems</Th>
            <Th className="hidden md:table-cell">Paciente</Th>
            <Th className="hidden lg:table-cell">Ingresada</Th>
            <Th>
              <span className="sr-only">Acciones</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {result.items.map((receta) => {
            const totalItems = receta.items[0]?.totalItems ?? receta.items.length;
            const paciente = `${receta.pacienteNombre} ${receta.pacienteApellido}`;
            const ingresada = formatFecha(receta.recetaFechaIngreso, result.zonaHoraria);
            return (
              <tr key={receta.recetaId}>
                <CeldaReceta recetaId={receta.recetaId} numero={receta.recetaNumeroInterno} paciente={paciente} extra={`Ingresada ${ingresada}`} />
                <td className="max-w-[10rem] px-2 py-2.5 text-zinc-700 sm:max-w-[32ch] sm:px-3">{resumenItemsPendientes(receta.items.map(nombreItem), totalItems)}</td>
                <CeldaPaciente nombre={paciente} />
                <td className="hidden whitespace-nowrap px-3 py-2.5 tabular-nums lg:table-cell">{ingresada}</td>
                <td className="px-2 py-2.5 sm:px-3">
                  <div className="flex flex-wrap items-start justify-end gap-1.5 sm:gap-2">
                    <VerRecetaPendienteDialog
                      receta={{
                        recetaNumeroInterno: receta.recetaNumeroInterno,
                        items: receta.items.map((item) => ({
                          itemRecetaId: item.itemRecetaId,
                          nombre: item.totalItems > 1 ? `${nombreItem(item)} (ítem ${item.posicion} de ${item.totalItems})` : nombreItem(item),
                          formaFarmaceutica: item.formaFarmaceutica,
                          cantidadUnidades: item.cantidadUnidades,
                          cantidadTotal: item.cantidadTotal,
                          unidadTotalSimbolo: item.unidadTotalSimbolo,
                          posologia: item.posologia,
                          duracionTratamientoDias: item.duracionTratamientoDias,
                          componentes: item.componentes,
                        })),
                      }}
                    />
                    {puedeTomar ? <TomarRecetaForm recetaId={receta.recetaId} /> : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function TablaEnCurso({ result }: { result: ListRecetasEnCursoOutput }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <Th>Receta Nº</Th>
            <Th>Ítems</Th>
            <Th className="hidden md:table-cell">Paciente</Th>
            <Th className="hidden lg:table-cell">Tomada por</Th>
            <Th className="hidden lg:table-cell">Tomada</Th>
            <Th>
              <span className="sr-only">Acciones</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {result.items.map((receta) => {
            const paciente = `${receta.pacienteNombre} ${receta.pacienteApellido}`;
            const tomada = formatFechaHora(receta.tomadaEn, result.zonaHoraria);
            return (
              <tr key={receta.recetaId}>
                <CeldaReceta recetaId={receta.recetaId} numero={receta.recetaNumeroInterno} paciente={paciente} extra={`Tomada por ${receta.tomadaPorNombre}, ${tomada}`} />
                <td className="max-w-[10rem] px-2 py-2.5 text-zinc-700 sm:max-w-[32ch] sm:px-3">{resumenItemsPendientes(receta.items.map(nombreItem), receta.items.length)}</td>
                <CeldaPaciente nombre={paciente} />
                <td className="hidden px-3 py-2.5 lg:table-cell">
                  <span className="flex items-center gap-2">
                    <Avatar name={receta.tomadaPorNombre} />
                    {receta.tomadaPorNombre}
                  </span>
                </td>
                <td className="hidden whitespace-nowrap px-3 py-2.5 tabular-nums lg:table-cell">{tomada}</td>
                <td className="px-2 py-2.5 sm:px-3">
                  <div className="flex justify-end">
                    <Link href={hrefToma(receta.recetaId)} className="btn btn-primary btn-sm">
                      <FlaskConical className="size-3.5" aria-hidden />
                      Abrir
                    </Link>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
