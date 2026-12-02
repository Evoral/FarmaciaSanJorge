import Link from "next/link";
import { CircleAlert, Pipette, ScrollText, SlidersHorizontal, TriangleAlert } from "lucide-react";
import { hrefHistorialDroga } from "@/modules/drogas/domain/historial";
import { ElaborarLoteDialog } from "@/modules/stock/ui/elaborar-lote-dialog";
import { hrefEtiquetaLotePdf } from "@/modules/stock/domain/etiqueta-lote";
import { ImprimirEtiquetaDialog } from "@/modules/preparaciones/ui/imprimir-etiqueta-dialog";
import { formatVencimientoLote } from "@/shared/format/fecha";
import { textoPorVencer } from "@/modules/stock/domain/vencimiento-partida";
import { MarcarVencidaDialog, ReanalisisDialog } from "@/modules/stock/ui/acciones-dt-partida";
import type { PartidaDetalle } from "@/modules/stock/application/get-partida";
import type { EtiquetaTamano } from "@/modules/etiqueta-tamanos/domain/etiqueta-tamano";
import type { HojaEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { CantidadFormateada } from "@/shared/format/cantidad";

export function AccionesPartida({
  puedeImprimirEtiqueta,
  partida,
  tamanos,
  hoja,
  puedeDiluir,
  puedeVerHistorial,
  puedeAjustar,
}: {
  puedeImprimirEtiqueta: boolean;
  partida: PartidaDetalle;
  tamanos: EtiquetaTamano[];
  hoja: HojaEtiqueta;
  puedeDiluir: boolean;
  puedeVerHistorial: boolean;
  puedeAjustar: boolean;
}) {
  return (
    <>
      {puedeImprimirEtiqueta ? (
        <ImprimirEtiquetaDialog
          pdfUrl={hrefEtiquetaLotePdf(partida.id)}
          tamanos={tamanos}
          hoja={hoja}
          small={false}
        />
      ) : null}
      {puedeDiluir ? (
        <ElaborarLoteDialog
          label="Diluir"
          icon={<Pipette className="size-4" aria-hidden />}
          className="btn btn-secondary"
          title="Elaborar una dilución con este lote"
          drogaId={partida.drogaId}
          partidaId={partida.id}
        />
      ) : null}
      {puedeVerHistorial ? (
        <Link
          href={hrefHistorialDroga(`/catalogos/drogas/${partida.drogaId}/historial`, [partida.id])}
          className="btn btn-secondary"
          title="Recetas en las que se usó este lote"
        >
          <ScrollText className="size-4" aria-hidden />
          Historial
        </Link>
      ) : null}
      {puedeAjustar ? (
        <Link href={`/stock/ajustes/nuevo?partidaId=${partida.id}`} className="btn btn-secondary">
          <SlidersHorizontal className="size-4" aria-hidden />
          Registrar ajuste
        </Link>
      ) : null}
    </>
  );
}

export function AvisoVencimiento({
  tieneSaldo,
  vencida,
  esDroga,
  dtPuedeActuar,
  partida,
  partidaNombre,
  disponible,
  porVencer,
  vigenteIso,
}: {
  tieneSaldo: boolean;
  vencida: boolean;
  esDroga: boolean;
  dtPuedeActuar: boolean;
  partida: PartidaDetalle;
  partidaNombre: string;
  disponible: CantidadFormateada | undefined;
  porVencer: boolean;
  vigenteIso: string | null;
}) {
  return tieneSaldo && vencida ? (
    <div role="alert" className="alert alert-danger mb-4">
      <CircleAlert aria-hidden />
      <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
        {esDroga ? (
          <p>
            <strong>Partida vencida: requiere acción del DT.</strong> Está bloqueada: no se puede reservar ni descontar hasta que el Director Técnico registre un
            reanálisis o la marque como vencida.{dtPuedeActuar ? null : " Avisale al Director Técnico."}
          </p>
        ) : (
          <p>
            <strong>Partida vencida.</strong> No se puede usar en preparaciones; registrá un ajuste por vencimiento para descontar su saldo.
          </p>
        )}
        {dtPuedeActuar ? (
          <div className="flex flex-wrap gap-2">
            <ReanalisisDialog partidaId={partida.id} partidaNombre={partidaNombre} jornadaActual={partida.jornadaActual} destacado />
            <MarcarVencidaDialog partidaId={partida.id} partidaNombre={partidaNombre} saldoTexto={disponible!.texto} />
          </div>
        ) : null}
      </div>
    </div>
  ) : tieneSaldo && porVencer && vigenteIso ? (
    <div className="alert alert-warn mb-4">
      <TriangleAlert aria-hidden />
      <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
        <p>
          <strong>{textoPorVencer(vigenteIso, partida.jornadaActual)}</strong> ({formatVencimientoLote(partida.fechaVencimientoVigente!)}).
          {esDroga ? " Al vencer queda bloqueada hasta que el Director Técnico registre un reanálisis o la marque como vencida." : null}
        </p>
        {dtPuedeActuar ? <ReanalisisDialog partidaId={partida.id} partidaNombre={partidaNombre} jornadaActual={partida.jornadaActual} destacado /> : null}
      </div>
    </div>
  ) : null;
}
