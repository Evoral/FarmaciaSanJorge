import Link from "next/link";
import { Eye, Pencil, Printer } from "lucide-react";
import type { ListPreparacionesOutput, PreparacionListItem } from "@/modules/preparaciones/application/list-preparaciones";
import { ESTADO_ETIQUETA_LABELS, estadoEtiqueta } from "@/modules/preparaciones/domain/listado";
import type { EstadoEtiqueta } from "@/modules/preparaciones/domain/listado";
import { hrefImprimirEtiquetas, hrefToma } from "@/modules/preparaciones/domain/toma";
import { colorFondoEtiqueta, type FondoEtiquetaConfig } from "@/modules/etiqueta-tamanos/domain/etiqueta-fondo";
import type { HojaEtiqueta } from "@/modules/etiqueta-tamanos/domain/etiqueta-hoja";
import type { EtiquetaTamano } from "@/modules/etiqueta-tamanos/domain/etiqueta-tamano";
import { EtiquetaParaImprimir } from "@/modules/preparaciones/ui/etiqueta-para-imprimir";
import { VerPreparacionDescartadaDialog } from "@/modules/preparaciones/ui/ver-preparacion-descartada-dialog";
import { ImprimirEtiquetasEnLista } from "@/modules/preparaciones/ui/imprimir-etiquetas-en-lista";
import { FORMA_FARMACEUTICA_LABELS, etiquetaDe } from "@/shared/labels/enum-labels";
import { formatFechaHora } from "@/shared/format/fecha";
import { ToneBadge, type BadgeTone } from "@/shared/ui/status-badge";
import { CeldaPaciente, CeldaReceta, Th } from "./celdas";

/** Same colors as before (the StatusBadge tones). */
const TONO_ETIQUETA: Record<EstadoEtiqueta, BadgeTone> = {
  PENDIENTE: "warn",
  GENERADA: "neutral",
  IMPRESA: "success",
};

export function TablaPreparaciones({
  result,
  esConfirmadas,
  puedeGenerarEtiqueta,
  puedeImprimirEtiqueta,
  puedeConfirmarEtiquetas,
  tamanos,
  hoja,
  fondoConfig,
}: {
  result: ListPreparacionesOutput;
  esConfirmadas: boolean;
  puedeGenerarEtiqueta: boolean;
  puedeImprimirEtiqueta: boolean;
  puedeConfirmarEtiquetas: boolean;
  tamanos: readonly EtiquetaTamano[];
  hoja: HojaEtiqueta;
  fondoConfig: FondoEtiquetaConfig | null;
}) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <Th>Receta Nº</Th>
            <Th>Ítem</Th>
            <Th className="hidden md:table-cell">Paciente</Th>
            <Th className="hidden lg:table-cell">Iniciada</Th>
            {esConfirmadas ? <Th className="hidden lg:table-cell">Confirmada</Th> : null}
            {esConfirmadas ? <Th className="hidden sm:table-cell">Etiqueta</Th> : null}
            <Th>
              <span className="sr-only">Acciones</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {result.items.map((p) => {
            const etiqueta = estadoEtiqueta(p.etiqueta);
            const paciente = `${p.pacienteNombre} ${p.pacienteApellido}`;
            const iniciada = formatFechaHora(p.iniciadaEn, result.zonaHoraria);
            const confirmada = p.confirmadaEn ? formatFechaHora(p.confirmadaEn, result.zonaHoraria) : null;
            return (
              <tr key={p.id}>
                <CeldaReceta
                  recetaId={p.recetaId}
                  numero={p.recetaNumeroInterno}
                  paciente={paciente}
                  extra={esConfirmadas && confirmada ? `Confirmada ${confirmada}` : `Iniciada ${iniciada}`}
                />
                <td className="max-w-[10rem] px-2 py-2.5 text-zinc-700 sm:max-w-[32ch] sm:px-3">
                  {p.itemDescripcion ?? etiquetaDe(FORMA_FARMACEUTICA_LABELS, p.formaFarmaceutica)}
                  {esConfirmadas ? (
                    <span className="mt-1 block sm:hidden">
                      {p.estado === "INICIADA" ? (
                        <ToneBadge tone="warn">Sin imprimir</ToneBadge>
                      ) : (
                        <ToneBadge tone={TONO_ETIQUETA[etiqueta]}>{ESTADO_ETIQUETA_LABELS[etiqueta]}</ToneBadge>
                      )}
                    </span>
                  ) : null}
                </td>
                <CeldaPaciente nombre={paciente} />
                <td className="hidden whitespace-nowrap px-3 py-2.5 tabular-nums lg:table-cell">{iniciada}</td>
                {esConfirmadas ? (
                  <td className="hidden whitespace-nowrap px-3 py-2.5 tabular-nums lg:table-cell">
                    {confirmada ?? (
                      <span className="text-zinc-400">
                        -<span className="sr-only">Sin fecha de confirmación</span>
                      </span>
                    )}
                  </td>
                ) : null}
                {esConfirmadas ? (
                  <td className="hidden px-2 py-2.5 sm:table-cell sm:px-3">
                    {p.estado === "INICIADA" ? (
                      <ToneBadge tone="warn">Sin imprimir</ToneBadge>
                    ) : (
                      <ToneBadge tone={TONO_ETIQUETA[etiqueta]}>{ESTADO_ETIQUETA_LABELS[etiqueta]}</ToneBadge>
                    )}
                  </td>
                ) : null}
                <td className="px-2 py-2.5 sm:px-3">
                  <div className="flex flex-wrap items-start justify-end gap-1.5 sm:gap-2">
                    <AccionFila
                      preparacion={p}
                      zonaHoraria={result.zonaHoraria}
                      puedeGenerarEtiqueta={puedeGenerarEtiqueta}
                      puedeImprimirEtiqueta={puedeImprimirEtiqueta}
                      puedeConfirmarEtiquetas={puedeConfirmarEtiquetas}
                      tamanos={tamanos}
                      hoja={hoja}
                      fondoConfig={fondoConfig}
                    />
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

function AccionFila({
  preparacion,
  puedeGenerarEtiqueta,
  puedeImprimirEtiqueta,
  puedeConfirmarEtiquetas,
  tamanos,
  hoja,
  fondoConfig,
  zonaHoraria,
}: {
  preparacion: PreparacionListItem;
  zonaHoraria: string;
  puedeGenerarEtiqueta: boolean;
  puedeImprimirEtiqueta: boolean;
  puedeConfirmarEtiquetas: boolean;
  tamanos: readonly EtiquetaTamano[];
  hoja: HojaEtiqueta;
  fondoConfig: FondoEtiquetaConfig | null;
}) {
  // Confirmadas lists only INICIADA preparaciones that hold a reserva (R26): marked as preparada, not printed yet.
  if (preparacion.estado === "INICIADA") {
    return (
      <>
        <Link href={hrefToma(preparacion.recetaId)} className="btn btn-secondary btn-sm">
          <Pencil className="size-3.5" aria-hidden />
          Editar preparación
        </Link>
        {puedeConfirmarEtiquetas && puedeImprimirEtiqueta ? (
          <ImprimirEtiquetasEnLista recetaId={preparacion.recetaId} tamanos={tamanos} hoja={hoja} fondoConfig={fondoConfig} />
        ) : (
          <Link href={hrefImprimirEtiquetas(preparacion.recetaId)} className="btn btn-primary btn-sm">
            <Printer className="size-3.5" aria-hidden />
            Imprimir
          </Link>
        )}
      </>
    );
  }
  if (preparacion.estado === "DESCARTADA") {
    return (
      <VerPreparacionDescartadaDialog
        preparacion={{
          recetaNumeroInterno: preparacion.recetaNumeroInterno,
          paciente: `${preparacion.pacienteNombre} ${preparacion.pacienteApellido}`,
          item: preparacion.itemDescripcion ?? etiquetaDe(FORMA_FARMACEUTICA_LABELS, preparacion.formaFarmaceutica),
          iniciada: formatFechaHora(preparacion.iniciadaEn, zonaHoraria),
        }}
      />
    );
  }
  if (preparacion.estado !== "CONFIRMADA") {
    return (
      <Link href={`/preparaciones/${preparacion.id}`} className="btn btn-secondary btn-sm">
        <Eye className="size-3.5" aria-hidden />
        Ver
      </Link>
    );
  }
  // One step: generates the etiqueta when missing, then opens the size dialog.
  const colorFondo = colorFondoEtiqueta(preparacion.formaFarmaceutica, fondoConfig);
  return (
    <EtiquetaParaImprimir
      preparacionId={preparacion.id}
      generada={preparacion.etiqueta !== null}
      impresa={preparacion.etiqueta?.impresa ?? false}
      puedeGenerar={puedeGenerarEtiqueta}
      puedeImprimir={puedeImprimirEtiqueta}
      tamanos={tamanos}
      hoja={hoja}
      colorFondo={colorFondo}
    />
  );
}
