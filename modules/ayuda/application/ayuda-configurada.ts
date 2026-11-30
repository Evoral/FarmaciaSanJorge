import "server-only";
import { ayudaConfigurada as ayudaConfiguradaInfra } from "../infrastructure/gemini.server";

export function ayudaConfigurada(): boolean {
  return ayudaConfiguradaInfra();
}
