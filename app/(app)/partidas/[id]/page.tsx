/**
 * `/partidas/[id]` (openspec/specs/reanalisis-partida/spec.md, openspec/specs/historial-droga/spec.md,
 * openspec/changes/lotes-elaborados): vencida DROGA partidas with saldo are blocked until the DT vigente acts;
 * Historial link is shown only when the target page would open.
 */
import { notFound } from "next/navigation";
import { requireSession } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";
import { getPartida } from "@/modules/stock/application/get-partida";
import { puedeVerHistorialDroga } from "@/modules/drogas/application/get-historial-droga";
import { kardexMovimientos } from "@/modules/stock/application/kardex-movimientos";
import { NotFoundError } from "@/shared/errors";
import { CorregirCostoForm } from "@/modules/stock/ui/corregir-costo-form";
import { CorregirPotenciaForm } from "@/modules/stock/ui/corregir-potencia-form";
import { getCatalogoUnidades } from "@/modules/unidades/application/catalogo-unidades";
import { formatCantidadesFila, formatNumero } from "@/shared/format/cantidad";
import { valorPotencia } from "@/shared/format/potencia";
import { PageHeader } from "@/shared/ui/page-header";
import { Toaster } from "@/shared/ui/toast";
import { dec } from "@/shared/decimal";
import { getHojaParaImprimir } from "@/modules/etiqueta-tamanos/application/get-hoja-para-imprimir";
import { listTamanosParaImprimir } from "@/modules/etiqueta-tamanos/application/list-tamanos-para-imprimir";
import { HOJA_PREDETERMINADA } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import { AccionesPartida, AvisoVencimiento } from "@/modules/stock/ui/partida-detalle/encabezado-partida";
import { ElaboracionPartida, LotesElaborados } from "@/modules/stock/ui/partida-detalle/origen-partida";
import { KardexPartida, ReanalisisPartida } from "@/modules/stock/ui/partida-detalle/movimientos-partida";
import { SaldoPartida } from "@/modules/stock/ui/partida-detalle/saldo-partida";

const KARDEX_PAGE_SIZE = 20;

interface PartidaDetallePageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PartidaDetallePage({ params, searchParams }: PartidaDetallePageProps) {
  const session = await requireSession();
  const { id } = await params;
  const query = await searchParams;
  const pageParam = typeof query.page === "string" ? query.page : undefined;
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);

  let partida: Awaited<ReturnType<typeof getPartida>>;
  try {
    partida = await getPartida(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const [kardex, { catalogo, unidades }] = await Promise.all([kardexMovimientos({ partidaId: id, page, pageSize: KARDEX_PAGE_SIZE }), getCatalogoUnidades()]);
  const unidad = { id: partida.unidadBaseId, simbolo: partida.unidadBaseSimbolo };
  // The costo correction can be typed per any vigente unit of the droga's magnitude (the price of a kg).
  const magnitudBase = unidades.find((u) => u.id === partida.unidadBaseId)?.tipoMagnitud;
  const unidadesCosto = unidades
    .filter((u) => u.tipoMagnitud === magnitudBase && (u.vigente || u.id === partida.unidadBaseId))
    .map((u) => ({ id: u.id, simbolo: u.simbolo, factorABase: u.factorABase }));
  // Saldo and cantidad inicial side by side: one unit for both (and for the part reserved by preparaciones).
  const [disponible, inicial, reservada] = formatCantidadesFila([partida.cantidadDisponible, partida.cantidadInicial, partida.cantidadReservada], unidad, catalogo);
  const puedeCorregirCosto = can(session, "stock.partida.costo.corregir");
  const puedeCorregirPotencia = can(session, "stock.partida.potencia.corregir");
  const puedeAjustar = can(session, "stock.ajuste.registrar");
  // Same gates as /catalogos/drogas/[id]/historial (its section guard + its use case), so the link never redirects.
  const puedeVerHistorial = can(session, "drogas.editar") && puedeVerHistorialDroga(session);

  // Expiry: always on the vencimiento VIGENTE (latest reanálisis, else the original date).
  const vigenteIso = partida.fechaVencimientoVigente ? partida.fechaVencimientoVigente.toISOString().slice(0, 10) : null;
  const reanalizada = partida.reanalisis.length > 0;
  const esDroga = partida.drogaClase === "DROGA";
  const tieneSaldo = dec(partida.cantidadDisponible).greaterThan(0);
  const vencida = partida.estadoVencimiento === "VENCIDA";
  const porVencer = partida.estadoVencimiento === "POR_VENCER";
  // Only a DT vigente acts; only on a DROGA partida with saldo (saldo 0 is terminal).
  const dtPuedeActuar = partida.sesionEsDtVigente && can(session, "stock.ajuste.autorizar") && esDroga && tieneSaldo && vigenteIso !== null;
  const partidaNombre = `${partida.drogaNombre} · lote ${partida.lote}`;
  // A partida that can be consumed today can be diluted (EL1).
  const puedeDiluir = can(session, "stock.lote.elaborar") && esDroga && tieneSaldo && !vencida;
  const elaboracion = partida.elaboracion;
  // An elaborated lot prints its frasco's etiqueta (also offered right after elaborating, in its dialog).
  const puedeImprimirEtiqueta = elaboracion !== null && can(session, "etiquetas.imprimir");
  const [tamanos, hoja] = puedeImprimirEtiqueta ? await Promise.all([listTamanosParaImprimir(), getHojaParaImprimir()]) : [[], HOJA_PREDETERMINADA];

  // Kardex page links keep any other query param of the page.
  function kardexPageHref(targetPage: number): string {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (key === "page" || value === undefined) continue;
      for (const v of Array.isArray(value) ? value : [value]) qs.append(key, v);
    }
    qs.set("page", String(targetPage));
    return `/partidas/${id}?${qs.toString()}`;
  }

  return (
    <div className="page">
      <PageHeader
        breadcrumbs={[{ label: "Inicio", href: "/" }, { label: "Stock", href: "/stock" }, { label: `Lote ${partida.lote}` }]}
        title={partida.drogaNombre}
        description={
          <>
            Lote <span className="font-mono text-zinc-900">{partida.lote}</span>
            {partida.origen === "EXISTENCIA_INICIAL"
              ? `${partida.proveedorId ? ` de ${partida.proveedorRazonSocial}` : ""} · existencia inicial`
              : partida.origen === "ELABORACION_PROPIA"
                ? elaboracion?.tipo === "DILUCION"
                  ? ` · dilución elaborada en la farmacia${
                      partida.actividadDeclarada !== null
                        ? ` de ${formatNumero(partida.actividadDeclarada, 6)} U.I./g`
                        : partida.potenciaDeclarada !== null
                          ? ` al ${valorPotencia(partida.potenciaDeclarada)}`
                          : ""
                    }`
                  : " · elaborado en la farmacia"
                : ` de ${partida.proveedorRazonSocial}`}
          </>
        }
        actions={
          puedeVerHistorial || puedeAjustar || puedeDiluir || puedeImprimirEtiqueta ? (
            <AccionesPartida
              puedeImprimirEtiqueta={puedeImprimirEtiqueta}
              partida={partida}
              tamanos={tamanos}
              hoja={hoja}
              puedeDiluir={puedeDiluir}
              puedeVerHistorial={puedeVerHistorial}
              puedeAjustar={puedeAjustar}
            />
          ) : null
        }
      />

      <AvisoVencimiento
        tieneSaldo={tieneSaldo}
        vencida={vencida}
        esDroga={esDroga}
        dtPuedeActuar={dtPuedeActuar}
        partida={partida}
        partidaNombre={partidaNombre}
        disponible={disponible}
        porVencer={porVencer}
        vigenteIso={vigenteIso}
      />

      <div className="split-layout">
        <div className="flex min-w-0 flex-col gap-4">
          {elaboracion ? <ElaboracionPartida elaboracion={elaboracion} kardex={kardex} catalogo={catalogo} /> : null}

          {partida.lotesElaborados.length > 0 ? <LotesElaborados partida={partida} unidad={unidad} catalogo={catalogo} /> : null}

          <KardexPartida
            kardex={kardex}
            catalogo={catalogo}
            page={page}
            KARDEX_PAGE_SIZE={KARDEX_PAGE_SIZE}
            kardexPageHref={kardexPageHref}
          />

          {esDroga ? (
            <ReanalisisPartida
              dtPuedeActuar={dtPuedeActuar}
              vencida={vencida}
              porVencer={porVencer}
              partida={partida}
              partidaNombre={partidaNombre}
              kardex={kardex}
            />
          ) : null}
        </div>

        <aside className="split-aside flex flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1" aria-label="Datos de la partida">
          <SaldoPartida
            disponible={disponible}
            inicial={inicial}
            partida={partida}
            reservada={reservada}
            reanalizada={reanalizada}
            tieneSaldo={tieneSaldo}
            vencida={vencida}
            porVencer={porVencer}
            kardex={kardex}
          />
        </aside>

        {puedeCorregirCosto || puedeCorregirPotencia ? (
          <div className="@container min-w-0 lg:col-start-1">
            <div className="grid items-start gap-4 @3xl:grid-cols-2">
              {puedeCorregirCosto ? (
                <section className="panel" aria-labelledby="corregir-costo-heading">
                  <div className="panel-header">
                    <h2 id="corregir-costo-heading">Corregir costo</h2>
                  </div>
                  <div className="panel-body">
                    <CorregirCostoForm partidaId={partida.id} costoUnitarioActual={partida.costoUnitario} unidadBaseId={partida.unidadBaseId} unidades={unidadesCosto} />
                  </div>
                </section>
              ) : null}

              {puedeCorregirPotencia ? (
                <section className="panel" aria-labelledby="corregir-potencia-heading">
                  <div className="panel-header">
                    <h2 id="corregir-potencia-heading">
                      {partida.actividadDeclarada !== null ? "Corregir actividad (U.I./g)" : "Corregir pureza"}
                    </h2>
                  </div>
                  <div className="panel-body">
                    <CorregirPotenciaForm
                      partidaId={partida.id}
                      potenciaActual={partida.potenciaDeclarada}
                      actividadActual={partida.actividadDeclarada}
                    />
                  </div>
                </section>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
      <Toaster />
    </div>
  );
}
