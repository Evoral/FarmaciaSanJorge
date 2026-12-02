"use client";

import {
  useState,
  useRef,
  useMemo,
} from "react";
import { filtrarOpciones } from "@/shared/ui/combobox";
import { agruparFilasParaStock } from "../../domain/existencia-inicial";
import type { ImportarPlanillaExcelResultado } from "../../application/importar-planilla-excel";
import type {
  FilaPlanillaConEstado,
  PartidaExistenciaInicialView,
  DrogaFaltanCargarRaw,
} from "../../application/get-planilla-relevamiento";
import {
  type OpcionConMagnitud,
  type OpcionSimple,
} from "./planilla.utils";
import { ImportarExcelDialog } from "./importar-excel-dialog";
import { useFilasPlanilla } from "./use-filas-planilla";
import { TablaRelevamiento } from "./tabla-relevamiento";
import { PasarAStockDialog } from "./pasar-a-stock-dialog";
import { PartidasPasadas } from "./partidas-pasadas";

export interface PlanillaExistenciaInicialProps {
  filas: FilaPlanillaConEstado[];
  partidas: PartidaExistenciaInicialView[];
  faltanCargar: DrogaFaltanCargarRaw[];
  drogas: OpcionConMagnitud[];
  proveedores: OpcionSimple[];
  unidades: OpcionConMagnitud[];
  puedeEditar: boolean;
  puedePasarAStock: boolean;
  puedeCorregirPartida?: boolean;
  puedeCorregirCosto?: boolean;
  dts?: readonly { id: string; label: string }[];
  operadorEsDt?: boolean;
  jornadaActual: string;
  abierto: boolean;
}

export function PlanillaExistenciaInicial({
  filas: initialFilas,
  partidas,
  faltanCargar,
  drogas,
  proveedores,
  unidades,
  puedeEditar,
  puedePasarAStock,
  puedeCorregirPartida = false,
  puedeCorregirCosto = false,
  dts = [],
  operadorEsDt = false,
  jornadaActual,
  abierto,
}: PlanillaExistenciaInicialProps) {
  const {
    filas,
    saveQueuesRef,
    rowErrors,
    handleAgregarFila,
    handleQuitarFila,
    updateFila,
    guardarFila,
  } = useFilasPlanilla({ initialFilas, puedeEditar, abierto });

  const dialogRef = useRef<HTMLDialogElement>(null);
  const [apertura, setApertura] = useState(0);

  const importDialogRef = useRef<HTMLDialogElement>(null);
  const [aperturaImport, setAperturaImport] = useState(0);
  const [ultimoResultadoImport, setUltimoResultadoImport] = useState<ImportarPlanillaExcelResultado | null>(null);

  const buscarDrogas = useMemo(
    () =>
      filtrarOpciones(
        drogas.map((d) => ({
          value: d.id,
          label: d.label,
          sinonimos: d.sinonimos,
        })),
      ),
    [drogas],
  );

  const buscarProveedores = useMemo(
    () =>
      filtrarOpciones(
        proveedores.map((p) => ({
          value: p.id,
          label: p.label,
        })),
      ),
    [proveedores],
  );

  const filasValidas = useMemo(
    () => filas.filter((f) => f.estado.tipo === "lista" || f.estado.tipo === "se_suma"),
    [filas],
  );

  const gruposPreview = useMemo(() => agruparFilasParaStock(filasValidas, jornadaActual), [filasValidas, jornadaActual]);

  return (
    <div className="flex flex-col gap-8">
      {abierto ? (
        <TablaRelevamiento
          filas={filas}
          filasValidas={filasValidas}
          puedeEditar={puedeEditar}
          puedePasarAStock={puedePasarAStock}
          ultimoResultadoImport={ultimoResultadoImport}
          setUltimoResultadoImport={setUltimoResultadoImport}
          setAperturaImport={setAperturaImport}
          importDialogRef={importDialogRef}
          dialogRef={dialogRef}
          handleAgregarFila={handleAgregarFila}
          rowErrors={rowErrors}
          drogas={drogas}
          unidades={unidades}
          buscarDrogas={buscarDrogas}
          buscarProveedores={buscarProveedores}
          updateFila={updateFila}
          guardarFila={guardarFila}
          handleQuitarFila={handleQuitarFila}
        />
      ) : null}

      <PasarAStockDialog
        dialogRef={dialogRef}
        apertura={apertura}
        setApertura={setApertura}
        filasValidas={filasValidas}
        gruposPreview={gruposPreview}
        saveQueuesRef={saveQueuesRef}
      />

      <ImportarExcelDialog
        importDialogRef={importDialogRef}
        aperturaImport={aperturaImport}
        setAperturaImport={setAperturaImport}
        setUltimoResultadoImport={setUltimoResultadoImport}
      />

      <PartidasPasadas
        partidas={partidas}
        faltanCargar={faltanCargar}
        drogas={drogas}
        proveedores={proveedores}
        unidades={unidades}
        dts={dts}
        operadorEsDt={operadorEsDt}
        puedeCorregirPartida={puedeCorregirPartida}
        puedeCorregirCosto={puedeCorregirCosto}
        abierto={abierto}
      />
    </div>
  );
}
