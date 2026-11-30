/** Sets or removes a query param and drops `page` on relative or absolute hrefs. */
export function hrefConParam(href: string, param: string, valor: string): string {
  const url = new URL(href, "http://local");
  if (valor) url.searchParams.set(param, valor);
  else url.searchParams.delete(param);
  url.searchParams.delete("page");
  const query = url.searchParams.toString();
  return query ? `${url.pathname}?${query}` : url.pathname;
}
