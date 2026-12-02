import Link from "next/link";
import { formatCantidad, formatNumero, type CatalogoUnidades, type UnidadOrigen } from "@/shared/format/cantidad";
import { valorPotencia } from "@/shared/format/potencia";
import { Cantidad } from "@/shared/ui/cantidad";
import { formatFechaHora } from "@/shared/format/fecha";
import type { ElaboracionDePartida, PartidaDetalle } from "@/modules/stock/application/get-partida";
import type { KardexMovimientosResult } from "@/modules/stock/application/kardex-movimientos";

export function ElaboracionPartida({
  elaboracion,
  kardex,
  catalogo,
}: {
  elaboracion: ElaboracionDePartida;
  kardex: KardexMovimientosResult;
  catalogo: CatalogoUnidades;
}) {
  return (
    <section aria-labelledby="elaboracion-heading" className="panel min-w-0">
      <div className="panel-header">
        <h2 id="elaboracion-heading">{elaboracion.tipo === "DILUCION" ? "Dilución" : "Elaboración"}</h2>
        <p>
          Elaborado por {elaboracion.elaboradoPorNombre} {elaboracion.elaboradoPorApellido} el {formatFechaHora(elaboracion.registradoEn, kardex.zonaHoraria)}
          {elaboracion.conFormula ? ", desde la fórmula de la droga" : ""}.{elaboracion.observacion ? ` ${elaboracion.observacion}` : ""}
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col" className="px-5 py-2">
                Lote consumido
              </th>
              <th scope="col" className="px-3 py-2">
                Droga
              </th>
              <th scope="col" className="hidden px-3 py-2 sm:table-cell">
                Pureza
              </th>
              <th scope="col" className="px-5 py-2 text-right">
                Cantidad
              </th>
            </tr>
          </thead>
          <tbody>
            {elaboracion.consumos.map((c) => (
              <tr key={c.partidaId}>
                <td className="px-5 py-2.5">
                  <Link href={`/partidas/${c.partidaId}`} className="font-mono font-semibold underline-offset-2 hover:underline">
                    {c.lote}
                  </Link>
                </td>
                <td className="px-3 py-2.5">{c.drogaNombre}</td>
                <td className="hidden px-3 py-2.5 font-mono tabular-nums sm:table-cell">
                  {c.actividadDeclarada !== null
                    ? `${formatNumero(c.actividadDeclarada, 6)} U.I./g`
                    : c.potenciaDeclarada !== null
                      ? valorPotencia(c.potenciaDeclarada)
                      : "100 %"}
                </td>
                <td className="whitespace-nowrap px-5 py-2.5 text-right font-mono tabular-nums">
                  <Cantidad valor={formatCantidad(c.cantidad, { id: c.unidadId, simbolo: c.unidadSimbolo }, catalogo)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function LotesElaborados({
  partida,
  unidad,
  catalogo,
}: {
  partida: PartidaDetalle;
  unidad: UnidadOrigen;
  catalogo: CatalogoUnidades;
}) {
  return (
    <section aria-labelledby="elaborados-heading" className="panel min-w-0">
      <div className="panel-header">
        <h2 id="elaborados-heading">Lotes elaborados con esta partida</h2>
      </div>
      <ul className="divide-y divide-zinc-100">
        {partida.lotesElaborados.map((l) => (
          <li key={l.partidaId} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-[0.8125rem]">
            <span>
              <Link href={`/partidas/${l.partidaId}`} className="font-mono font-semibold underline-offset-2 hover:underline">
                {l.lote}
              </Link>{" "}
              <span className="text-zinc-600">
                · {l.drogaNombre} · {l.tipo === "DILUCION" ? "dilución" : "elaborado"}
              </span>
            </span>
            <span className="font-mono tabular-nums text-zinc-700">
              <Cantidad valor={formatCantidad(l.cantidadConsumida, unidad, catalogo)} /> usados
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
