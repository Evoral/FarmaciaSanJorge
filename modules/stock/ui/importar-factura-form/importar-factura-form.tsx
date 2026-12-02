"use client";

/** openspec/specs/sinonimos-droga/spec.md ("Nombre elegido al cargar"): synonym is display-only, partida is keyed by droga_id. */
import { useMemo, useState } from "react";
import { Plus, TriangleAlert } from "lucide-react";
import { importarFacturaCompraAction } from "../actions";
import type { VistaPreviaFactura } from "../../domain/importacion-factura-compra";
import { SimpleForm } from "@/shared/ui/simple-form";
import { agregarYEnfocar, filaDeLista } from "@/shared/ui/enfocar-al-agregar";
import { filtrarOpciones, type ComboboxOption } from "@/shared/ui/combobox";
import { NuevaDrogaDialog } from "@/modules/drogas/ui/nueva-droga-dialog";
import type { UnidadOpcion } from "@/modules/drogas/ui/droga-form";
import type { DrogaCreada } from "@/modules/drogas/ui/action-state";
import { numeroONull, numeroParaInput } from "@/shared/decimal/numero-ingresado";
import { type LineaEditable, loteManual } from "./importar-factura.utils";
import { EncabezadoFactura } from "./encabezado-factura";
import { FilaLote } from "./fila-lote";

export interface OpcionSimple {
  id: string;
  label: string;
}

export interface OpcionConMagnitud extends OpcionSimple {
  tipoMagnitud: string;
  clase?: string;
  seDosificaEnUi?: boolean;
  admiteConcentracion?: boolean;
  simbolo?: string;
  sinonimos?: string[];
}

export const VISTA_PREVIA_MANUAL: VistaPreviaFactura = {
  comprobante: { emisorCuit: null, letra: null, puntoVenta: "", numero: "", fechaEmision: "", cae: null, subtotal: null, iva: null, total: null },
  proveedor: null,
  lineas: [],
  advertencias: [],
};

/** The lote whose "Crear «…»" opened the alta dialog, and the name it starts with. */
export interface AltaProducto {
  indice: number;
  nombre: string;
}

export interface ImportarFacturaFormProps {
  vistaPrevia: VistaPreviaFactura;
  drogas: OpcionConMagnitud[];
  proveedores: OpcionSimple[];
  unidades: OpcionConMagnitud[];
  /** `drogas.crear`: offer "Crear «…»" for products missing from the catalog. */
  puedeCrearProducto: boolean;
  unidadesAltaDroga: UnidadOpcion[];
  /** `contralorActivoParaAltaDroga()`: a controlled alta asks for its saldo de apertura. */
  contralorActivo: boolean;
  manual?: boolean;
  onImportada: () => void;
}

export function ImportarFacturaForm({
  vistaPrevia,
  drogas: drogasIniciales,
  proveedores,
  unidades,
  puedeCrearProducto,
  unidadesAltaDroga,
  contralorActivo,
  manual = false,
  onImportada,
}: ImportarFacturaFormProps) {
  const [drogas, setDrogas] = useState(drogasIniciales);
  const [alta, setAlta] = useState<AltaProducto | null>(null);
  const { comprobante } = vistaPrevia;
  const [proveedor, setProveedor] = useState<ComboboxOption | null>(
    vistaPrevia.proveedor ? { value: vistaPrevia.proveedor.id, label: vistaPrevia.proveedor.razonSocial } : null,
  );
  const [letra, setLetra] = useState<string>(comprobante.letra ?? "");
  const [puntoVenta, setPuntoVenta] = useState(comprobante.puntoVenta);
  const [numero, setNumero] = useState(comprobante.numero);
  const [fechaEmision, setFechaEmision] = useState(comprobante.fechaEmision);
  const [lineas, setLineas] = useState<LineaEditable[]>(() =>
    manual ? [loteManual()] : vistaPrevia.lineas.map((l) => ({
      codigo: l.codigo,
      descripcion: l.descripcion,
      drogaTexto: l.drogaTexto,
      unidadTexto: l.unidadTexto,
      despacho: l.despacho,
      paisOrigen: l.paisOrigen,
      matcheada: l.drogaId !== null,
      // Matched through a remembered synonym: the field shows the invoice's text, the canonical name as a hint (openspec/specs/sinonimos-droga/spec.md).
      droga: l.drogaId ? { value: l.drogaId, label: l.drogaNombre ?? l.drogaTexto, sinonimo: l.via === "ALIAS" && l.drogaNombre ? l.drogaTexto : null } : null,
      unidadCompraId: l.unidadCompraId ?? "",
      // Shown es-AR (comma decimals): the parser's canonical "1234.5" would read as ambiguous once edited.
      cantidad: numeroParaInput(l.cantidad),
      precioUnitario: numeroParaInput(l.precioUnitario),
      lote: l.lote,
      fechaVencimiento: l.fechaVencimiento ?? "",
      tipoIngreso: "",
      potenciaDeclarada: "",
      actividadDeclarada: "",
      numeroValeAdquisicion: "",
      recordar: true,
      omitir: false,
    })),
  );

  const buscarDrogas = useMemo(() => filtrarOpciones(drogas.map((d) => ({ value: d.id, label: d.label, sinonimos: d.sinonimos }))), [drogas]);
  const buscarProveedores = useMemo(() => filtrarOpciones(proveedores.map((p) => ({ value: p.id, label: p.label }))), [proveedores]);
  const magnitudDe = (drogaId: string | undefined) => drogas.find((d) => d.id === drogaId)?.tipoMagnitud ?? null;

  function quitarLote(indice: number) {
    setLineas((actuales) => actuales.filter((_, i) => i !== indice));
    setAlta((actual) => (actual === null || actual.indice === indice ? null : actual.indice > indice ? { ...actual, indice: actual.indice - 1 } : actual));
  }

  /** Manual mode, after saving: a blank invoice again (the success message stays visible). */
  function reiniciar() {
    setProveedor(null);
    setLetra("");
    setPuntoVenta("");
    setNumero("");
    setFechaEmision("");
    setLineas([loteManual()]);
    setAlta(null);
  }

  function actualizar(indice: number, cambios: Partial<LineaEditable>) {
    setLineas((actuales) => actuales.map((l, i) => (i === indice ? { ...l, ...cambios } : l)));
  }

  /** A droga belongs to the product, not the lote: applied to every lote of the same code. */
  function elegirDroga(indice: number, droga: ComboboxOption | null, magnitud = magnitudDe(droga?.value)) {
    const codigo = lineas[indice]!.codigo;
    setLineas((actuales) =>
      actuales.map((l) => {
        if (l.codigo !== codigo) return l;
        const unidadValida = unidades.some((u) => u.id === l.unidadCompraId && u.tipoMagnitud === magnitud);
        const cambioDroga = l.droga?.value !== droga?.value;
        return {
          ...l,
          droga,
          matcheada: false,
          unidadCompraId: unidadValida ? l.unidadCompraId : "",
          ...(cambioDroga ? { tipoIngreso: "", potenciaDeclarada: "", actividadDeclarada: "" } : {}),
        };
      }),
    );
  }

  function abrirAlta(indice: number, texto: string) {
    setAlta({ indice, nombre: texto.trim() || lineas[indice]!.drogaTexto });
  }

  function drogaCreada(creada: DrogaCreada) {
    if (!alta) return;
    const tipoMagnitud = unidades.find((u) => u.id === creada.unidadBaseId)?.tipoMagnitud ?? "";
    setDrogas((actuales) => [...actuales, { id: creada.id, label: creada.nombre, tipoMagnitud, clase: creada.clase }]);
    elegirDroga(alta.indice, { value: creada.id, label: creada.nombre }, tipoMagnitud);
    setAlta(null);
  }

  const activas = lineas.filter((l) => !l.omitir);
  const incompletas = activas.filter((l) => !l.droga || !l.unidadCompraId).length;
  // The date picker submits through a hidden input, which the browser never validates: checked here.
  const sinVencimiento = activas.filter((l) => l.droga && !l.fechaVencimiento && (drogas.find((d) => d.id === l.droga?.value)?.clase ?? "DROGA") === "DROGA").length;
  const faltaEncabezado = !proveedor || !letra;
  const bloqueos = [
    !proveedor ? "Elegí el proveedor." : null,
    !letra ? "Elegí la letra del comprobante." : null,
    incompletas > 0 ? `Falta elegir droga o unidad en ${incompletas === 1 ? "1 lote" : `${incompletas} lotes`}.` : null,
    sinVencimiento > 0 ? `Falta el vencimiento en ${sinVencimiento === 1 ? "1 lote" : `${sinVencimiento} lotes`} de droga (solo excipientes y materiales pueden no vencer).` : null,
    activas.length === 0 ? "Todos los lotes están marcados para no ingresar." : null,
  ].filter((b): b is string => b !== null);
  const totalLineas = lineas.reduce((suma, l) => suma + (Number(numeroONull(l.cantidad)) || 0) * (Number(numeroONull(l.precioUnitario)) || 0), 0);
  const subtotalFactura = comprobante.subtotal === null ? null : Number(comprobante.subtotal);
  const difiereDelSubtotal = subtotalFactura !== null && Math.abs(totalLineas - subtotalFactura) > 0.05;

  function payload() {
    const equivalencias = new Map<string, string>();
    for (const l of activas) {
      if (!l.matcheada && l.recordar && l.droga && l.drogaTexto.trim()) equivalencias.set(l.drogaTexto, l.droga.value);
    }
    return {
      origen: manual ? "manual" : "pdf",
      proveedorId: proveedor?.value ?? "",
      letra,
      puntoVenta,
      numero,
      fechaEmision,
      cae: comprobante.cae,
      subtotal: comprobante.subtotal,
      iva: comprobante.iva,
      total: comprobante.total,
      lineas: activas.map((l) => {
        const esUi = drogas.find((d) => d.id === l.droga?.value)?.seDosificaEnUi === true;
        return {
          drogaId: l.droga?.value ?? "",
          lote: l.lote,
          fechaVencimiento: l.fechaVencimiento || undefined,
          cantidadCompra: l.cantidad,
          unidadCompraId: l.unidadCompraId,
          precioUnitario: l.precioUnitario,
          tipoIngreso: esUi ? (l.tipoIngreso || undefined) : undefined,
          potenciaDeclarada: esUi && l.tipoIngreso === "UI" ? undefined : l.potenciaDeclarada.trim() || undefined,
          actividadDeclarada: esUi && l.tipoIngreso === "UI" ? l.actividadDeclarada.trim() || undefined : undefined,
          numeroValeAdquisicion: l.numeroValeAdquisicion.trim() || undefined,
          despachoImportacion: l.despacho,
          paisOrigen: l.paisOrigen,
        };
      }),
      equivalencias: [...equivalencias].map(([aliasTexto, drogaId]) => ({ aliasTexto, drogaId })),
    };
  }

  return (
    <>
      <SimpleForm
        action={importarFacturaCompraAction}
        accion="stock.partida.ingresar"
        submitLabel={activas.length === 1 ? "Ingresar 1 partida" : `Ingresar ${activas.length} partidas`}
        pendingLabel="Ingresando…"
        submitDisabled={bloqueos.length > 0}
        submitDisabledReason={
          <ul className="flex flex-col gap-1">
            {bloqueos.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        }
        onSuccess={() => {
          if (manual) reiniciar();
          onImportada();
        }}
      >
        <input type="hidden" name="facturaJson" value={JSON.stringify(payload())} />

        {vistaPrevia.advertencias.length > 0 ? (
          <div role="note" className="alert alert-warn">
            <TriangleAlert aria-hidden />
            <ul className="flex list-disc flex-col gap-1 pl-4">
              {vistaPrevia.advertencias.map((a, i) => (
                <li key={i}>{a.mensaje}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <EncabezadoFactura
          manual={manual}
          puntoVenta={puntoVenta}
          setPuntoVenta={setPuntoVenta}
          numero={numero}
          setNumero={setNumero}
          letra={letra}
          setLetra={setLetra}
          buscarProveedores={buscarProveedores}
          proveedor={proveedor}
          setProveedor={setProveedor}
          fechaEmision={fechaEmision}
          setFechaEmision={setFechaEmision}
          comprobante={comprobante}
          difiereDelSubtotal={difiereDelSubtotal}
          totalLineas={totalLineas}
        />

        <fieldset className="flex flex-col gap-4 border-t border-zinc-100 pt-5">
          <legend className="sr-only">Lotes</legend>
          <p className="text-sm font-semibold text-zinc-900" aria-hidden>
            Lotes ({lineas.length})
          </p>
          {lineas.map((l, i) => (
            <FilaLote
              key={manual ? l.codigo : i}
              l={l}
              i={i}
              lineas={lineas}
              manual={manual}
              unidades={unidades}
              drogas={drogas}
              alta={alta}
              setAlta={setAlta}
              quitarLote={quitarLote}
              actualizar={actualizar}
              elegirDroga={elegirDroga}
              abrirAlta={abrirAlta}
              puedeCrearProducto={puedeCrearProducto}
              buscarDrogas={buscarDrogas}
              magnitudDe={magnitudDe}
            />
          ))}
          {manual ? (
            <button type="button" className="add-row-button" onClick={() => agregarYEnfocar(() => setLineas((actuales) => [...actuales, loteManual()]), () => filaDeLista("factura-linea"))}>
              <Plus className="size-4" aria-hidden />
              Agregar lote
            </button>
          ) : null}
          <p id="precioUnitario-ayuda" className="field-help">
            Precio por unidad de compra, sin IVA, como figura en la factura (ej.: $ 50.000 el kg: elegí kg e ingresá 50000); se convierte solo a costo por unidad base. Pureza
            vacía = 100 %.
          </p>
          {incompletas > 0 || faltaEncabezado || activas.length === 0 ? (
            <p className="field-help">
              {faltaEncabezado ? "Elegí el proveedor y la letra del comprobante. " : ""}
              {incompletas > 0 ? `Falta elegir droga o unidad en ${incompletas === 1 ? "1 lote" : `${incompletas} lotes`}. ` : ""}
              {activas.length === 0 ? "Todos los lotes están marcados para no ingresar." : ""}
            </p>
          ) : null}
        </fieldset>
      </SimpleForm>
      {/* Rendered outside the invoice <form> because <form> elements cannot nest. */}
      {puedeCrearProducto ? (
        <NuevaDrogaDialog
          abierta={alta !== null}
          nombreInicial={alta?.nombre ?? ""}
          subtitulo={alta ? `Al crearlo queda elegido en el lote ${alta.indice + 1} de la factura.` : undefined}
          unidades={unidadesAltaDroga}
          contralorActivo={contralorActivo}
          onCreada={drogaCreada}
          onCerrar={() => setAlta(null)}
        />
      ) : null}
    </>
  );
}
