import { getFichaParaImprimir } from "./get-ficha-para-imprimir";
import { buildFichaTecnicaPdf } from "../infrastructure/ficha-pdf";
import type { FichaParaImprimir } from "../infrastructure/ficha-repository";
import type { LotePesadaImprimir, PesadaDeLineaImprimir, PesadaImprimir } from "../infrastructure/ficha-pdf";

export type { LotePesadaImprimir, PesadaDeLineaImprimir, PesadaImprimir };

export interface FichaTecnicaPdfResult {
  fichaId: string;
  version: number;
  pdf: Buffer;
}

export async function imprimirFichaTecnicaPdf(id: string): Promise<FichaTecnicaPdfResult> {
  const ficha = await getFichaParaImprimir(id);
  const pdf = await buildFichaTecnicaPdf(ficha);
  return { fichaId: ficha.id, version: ficha.version, pdf };
}

export async function renderFichaTecnicaPdf(ficha: FichaParaImprimir, pesada: PesadaImprimir): Promise<FichaTecnicaPdfResult> {
  return { fichaId: ficha.id, version: ficha.version, pdf: await buildFichaTecnicaPdf(ficha, pesada) };
}
