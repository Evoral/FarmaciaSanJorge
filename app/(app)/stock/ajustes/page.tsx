import type { ParamsAjustes } from "@/modules/stock/domain/ajustes-listado";
import { AjustesListado } from "@/modules/stock/ui/ajustes-listado";

interface AjustesPageProps {
  searchParams: Promise<ParamsAjustes & { page?: string; registrado?: string }>;
}

export default async function AjustesPage({ searchParams }: AjustesPageProps) {
  return (
    <div className="page list-view">
      <AjustesListado
        params={await searchParams}
        basePath="/stock/ajustes"
        breadcrumbs={[{ label: "Inicio", href: "/" }, { label: "Stock", href: "/stock" }, { label: "Ajuste de Stock" }]}
        title="Ajuste de Stock"
      />
    </div>
  );
}
