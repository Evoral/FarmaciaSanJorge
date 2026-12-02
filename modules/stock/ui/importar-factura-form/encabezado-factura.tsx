"use client";

import type { Dispatch, SetStateAction } from "react";
import { formatearComprobante, type VistaPreviaFactura } from "../../domain/importacion-factura-compra";
import { DateInput } from "@/shared/ui/date-input";
import { Combobox, type ComboboxOption } from "@/shared/ui/combobox";
import { LETRAS, formatearMonto } from "./importar-factura.utils";

export interface EncabezadoFacturaProps {
  manual: boolean;
  puntoVenta: string;
  setPuntoVenta: Dispatch<SetStateAction<string>>;
  numero: string;
  setNumero: Dispatch<SetStateAction<string>>;
  letra: string;
  setLetra: Dispatch<SetStateAction<string>>;
  buscarProveedores: (query: string) => Promise<readonly ComboboxOption[]>;
  proveedor: ComboboxOption | null;
  setProveedor: Dispatch<SetStateAction<ComboboxOption | null>>;
  fechaEmision: string;
  setFechaEmision: Dispatch<SetStateAction<string>>;
  comprobante: VistaPreviaFactura["comprobante"];
  difiereDelSubtotal: boolean;
  totalLineas: number;
}

export function EncabezadoFactura({
  manual,
  puntoVenta,
  setPuntoVenta,
  numero,
  setNumero,
  letra,
  setLetra,
  buscarProveedores,
  proveedor,
  setProveedor,
  fechaEmision,
  setFechaEmision,
  comprobante,
  difiereDelSubtotal,
  totalLineas,
}: EncabezadoFacturaProps) {
  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-3 text-sm font-semibold text-zinc-900">
        {manual && !puntoVenta && !numero ? "Datos de la factura" : `Comprobante ${formatearComprobante(letra || null, puntoVenta, numero)}`}
      </legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <Combobox id="proveedorId-buscar" label="Proveedor" placeholder="Buscar proveedor" name="proveedorId" search={buscarProveedores} value={proveedor} onChange={setProveedor} />
        <div className="field">
          <label htmlFor="fechaEmision" className="field-label">
            Fecha de la factura
          </label>
          <DateInput id="fechaEmision" name="fechaEmision" value={fechaEmision} onValueChange={setFechaEmision} required />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="field">
          <label htmlFor="letra" className="field-label">
            Letra
          </label>
          <select id="letra" name="letra" required value={letra} onChange={(e) => setLetra(e.target.value)} className="input">
            <option value="">Elegí la letra</option>
            {LETRAS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="puntoVenta" className="field-label">
            Punto de venta
          </label>
          <input id="puntoVenta" name="puntoVenta" required inputMode="numeric" value={puntoVenta} onChange={(e) => setPuntoVenta(e.target.value)} className="input font-mono" />
        </div>
        <div className="field">
          <label htmlFor="numero" className="field-label">
            Número
          </label>
          <input id="numero" name="numero" required maxLength={30} value={numero} onChange={(e) => setNumero(e.target.value)} className="input font-mono" />
        </div>
      </div>
      {manual ? null : (
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-4 text-sm">
          <div>
            <dt className="text-zinc-500">Subtotal (neto)</dt>
            <dd className="font-mono">{comprobante.subtotal === null ? "—" : formatearMonto(Number(comprobante.subtotal))}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">IVA</dt>
            <dd className="font-mono">{comprobante.iva === null ? "—" : formatearMonto(Number(comprobante.iva))}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Total</dt>
            <dd className="font-mono">{comprobante.total === null ? "—" : formatearMonto(Number(comprobante.total))}</dd>
          </div>
        </dl>
      )}
      {difiereDelSubtotal ? (
        <p className="field-help">
          Cantidad × precio de los lotes suma {formatearMonto(totalLineas)}, distinto del subtotal de la factura. Revisá cantidades y precios.
        </p>
      ) : null}
    </fieldset>
  );
}
