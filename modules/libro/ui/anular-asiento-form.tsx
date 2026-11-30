"use client";

import { TriangleAlert } from "lucide-react";
import { anularAsientoAction } from "./actions";
import { ReauthAwareForm } from "@/modules/auth/ui/reauth-aware-form";
import { CoFirmaDt, type CoFirmaDtOpcion } from "@/shared/ui/co-firma-dt";

export type DtOpcion = CoFirmaDtOpcion;

export interface AnularAsientoFormProps {
  asientoId: string;
  numeroCorrelativo: string;
  dts: DtOpcion[];
}

export function AnularAsientoForm({ asientoId, numeroCorrelativo, dts }: AnularAsientoFormProps) {
  return (
    <section className="panel" data-tone="danger" aria-labelledby="anular-heading">
      <div className="panel-header">
        <h2 id="anular-heading">Anular asiento Nº {numeroCorrelativo}</h2>
      </div>
      <div className="panel-body flex flex-col gap-4">
        <div className="alert alert-danger">
          <TriangleAlert aria-hidden />
          <p>Esta acción es irreversible. El asiento queda anulado; su egreso de stock se mantiene.</p>
        </div>
        <ReauthAwareForm action={anularAsientoAction} submitLabel="Anular asiento" pendingLabel="Anulando…" submitVariant="danger-solid">
          <input type="hidden" name="asientoId" value={asientoId} />
          <div className="field">
            <label htmlFor="motivo" className="field-label">
              Motivo
            </label>
            <textarea id="motivo" name="motivo" required rows={2} className="input" />
          </div>
          <CoFirmaDt dts={dts} titulo="Firma del Director Técnico" />
        </ReauthAwareForm>
      </div>
    </section>
  );
}
