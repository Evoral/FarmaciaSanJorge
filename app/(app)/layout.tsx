/**
 * Authenticated shell layout: `requireSession()` is the real security boundary (`proxy.ts` is only an optimistic
 * cookie-presence redirect).
 */
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import Link from "next/link";
import { requireSession, clearSessionCookie } from "@/shared/auth/session";
import { can } from "@/shared/auth/authorize";
import { AuthenticationError, PasosPendientesError } from "@/shared/errors";
import { rutaDelPaso } from "@/shared/auth/pasos";
import { AUTH_POLICY } from "@/shared/auth/policy";
import { logout } from "@/modules/auth/application/logout";
import { resumenJornadasPendientes } from "@/modules/cierres/application/list-jornadas-pendientes";
import { resumenDestruccion } from "@/modules/archivo/application/resumen-destruccion";
import { resumenVencimientosDrogas } from "@/modules/stock/application/vencimientos-drogas";
import { resumenBajoMinimo } from "@/modules/stock/application/alertas-stock";
import { resumenRelevamiento } from "@/modules/stock/application/resumen-relevamiento";
import { cargarAvisoIntegridad } from "@/modules/libro/application/cargar-aviso-integridad";
import { etiquetaLibro } from "@/modules/libro/domain/integridad";
import { getMarcaTenant, type MarcaTenantVista } from "@/modules/farmacia/application/get-marca-tenant";
import { getLogger } from "@/shared/logging/logger";
import { OperadorProvider } from "@/modules/operadores/ui/operador-provider";
import { AppShell } from "./app-shell";
import { ayudaConfigurada } from "@/modules/ayuda/application/ayuda-configurada";
import { SIDEBAR_COLLAPSED_COOKIE } from "./sidebar-state";
import { accesosSections, catalogosSections, configuracionSections, firstSectionHref, gestionDtSections } from "./nav-sections";

export default async function AppLayout({ children, modal }: { children: ReactNode; modal: ReactNode }) {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    if (error instanceof AuthenticationError) {
      redirect("/login");
    }
    // A temporary password or a missing PIN must be resolved first (openspec/specs/contrasena-temporal/spec.md).
    if (error instanceof PasosPendientesError) {
      redirect(rutaDelPaso(error.paso));
    }
    throw error;
  }

  async function logoutAction() {
    "use server";
    await logout();
    await clearSessionCookie();
    redirect("/login");
  }

  // First reachable section from ./nav-sections.ts so sidebar links never target a layout guard that redirects back.
  const catalogosHref = firstSectionHref(catalogosSections(session));
  const accesosHref = firstSectionHref(accesosSections(session));
  const configuracionHref = firstSectionHref(configuracionSections(session));
  const seccionesGestionDt = gestionDtSections(session);
  const gestionDtHref = firstSectionHref(seccionesGestionDt);

  // Fail-soft banners gated on the same permiso each underlying query enforces so a banner failure never breaks the app.
  const puedeCierres = can(session, "cierres.ver");
  let resumenCierres: Awaited<ReturnType<typeof resumenJornadasPendientes>> | null = null;
  if (puedeCierres) {
    try {
      resumenCierres = await resumenJornadasPendientes();
    } catch (error) {
      getLogger().error({ error }, "Failed to load cierres pending-jornadas banner summary");
      resumenCierres = null;
    }
  }

  const puedeDestruccionArchivo = can(session, "archivo.destruccion.gestionar");
  let resumenDestruccionArchivo: Awaited<ReturnType<typeof resumenDestruccion>> | null = null;
  if (puedeDestruccionArchivo) {
    try {
      resumenDestruccionArchivo = await resumenDestruccion();
    } catch (error) {
      getLogger().error({ error }, "Failed to load archivo destruccion-pendiente banner summary");
      resumenDestruccionArchivo = null;
    }
  }

  // Vencimientos of DROGA partidas (openspec/specs/reanalisis-partida/spec.md): links to Gestión DT when reachable, else /stock?vencidas=1.
  const puedeVencimientos = can(session, "stock.ver");
  let resumenVencimientos: Awaited<ReturnType<typeof resumenVencimientosDrogas>> | null = null;
  if (puedeVencimientos) {
    try {
      resumenVencimientos = await resumenVencimientosDrogas();
    } catch (error) {
      getLogger().error({ error }, "Failed to load vencimientos banner summary");
      resumenVencimientos = null;
    }
  }
  let drogasBajoMinimo = 0;
  if (puedeVencimientos) {
    try {
      drogasBajoMinimo = await resumenBajoMinimo();
    } catch (error) {
      getLogger().error({ error }, "Failed to load stock bajo-minimo banner summary");
    }
  }

  let bannerRelevamiento: Awaited<ReturnType<typeof resumenRelevamiento>> | null = null;
  if (puedeVencimientos) {
    try {
      bannerRelevamiento = await resumenRelevamiento();
    } catch (error) {
      getLogger().error({ error }, "Failed to load relevamiento inicial banner summary");
    }
  }
  const vencimientosHref = seccionesGestionDt.some((seccion) => seccion.href === "/cierres/vencimientos") ? "/cierres/vencimientos" : "/stock?vencidas=1";

  // "Archivo" requires `archivo.lotes.gestionar` (same as app/(app)/archivo/layout.tsx), not `archivo.destruccion.gestionar`.
  const puedeArchivo = can(session, "archivo.lotes.gestionar");

  const entregasHref = can(session, "entregas.registrar") ? "/entregas" : null;

  // "Reportes" excludes dedicated nav entries and `reportes.usuarios` (which lives under "Usuarios y accesos").
  const puedeReportes =
    can(session, "reportes.ver") ||
    can(session, "stock.valorizado.ver") ||
    can(session, "stock.ver") ||
    can(session, "cierres.reporte") ||
    can(session, "reportes.auditoria");

  const librosQuebrados = await cargarAvisoIntegridad(session);

  // Tenant brand for navbar (openspec/specs/logo-farmacia/spec.md); fail-soft fallback to generic logo.
  let marca: MarcaTenantVista | null = null;
  try {
    marca = await getMarcaTenant();
  } catch (error) {
    getLogger().error({ error }, "Failed to load the tenant brand for the navbar");
  }

  const sidebarCollapsed = (await cookies()).get(SIDEBAR_COLLAPSED_COOKIE)?.value === "1";

  const avisos: Aviso[] = [];
  if (librosQuebrados.length > 0) {
    avisos.push({
      key: "integridad",
      tone: "danger",
      href: "/libro/integridad",
      linkLabel: "Ver integridad",
      content: (
        <>
          <b className="font-semibold">Se rompió la integridad {librosQuebrados.map((l) => `del ${etiquetaLibro(l.tipo).toLowerCase()} (asiento Nº ${l.primerQuiebreNumero})`).join(" y ")}.</b>{" "}
          Los registros pudieron haber sido alterados o un cambio del sistema cortó la cadena. Contactá a soporte y revisá Auditoría.
        </>
      ),
    });
  }
  if (resumenCierres && resumenCierres.cantidad > 0) {
    const { cantidad, masAntigua } = resumenCierres;
    avisos.push({
      key: "cierres",
      tone: masAntigua?.fueraDeTermino ? "danger" : "warn",
      href: "/cierres",
      linkLabel: "Ver firmas",
      content: (
        <>
          <b className="font-semibold tabular-nums">{cantidad}</b> jornada{cantidad === 1 ? "" : "s"} pendiente{cantidad === 1 ? "" : "s"} de firma
          {masAntigua ? ` · la más antigua: ${masAntigua.fecha} (${masAntigua.antiguedadDias} día${masAntigua.antiguedadDias === 1 ? "" : "s"})` : ""}
          {masAntigua?.fueraDeTermino ? " — fuera de término" : ""}
        </>
      ),
    });
  }
  if (resumenVencimientos && (resumenVencimientos.drogasVencidas > 0 || resumenVencimientos.drogasPorVencer > 0)) {
    const { drogasVencidas, drogasPorVencer } = resumenVencimientos;
    avisos.push({
      key: "vencimientos",
      tone: drogasVencidas > 0 ? "danger" : "warn",
      href: vencimientosHref,
      linkLabel: "Ver vencimientos",
      content: (
        <>
          {drogasVencidas > 0 ? (
            <>
              <b className="font-semibold tabular-nums">{drogasVencidas}</b> droga{drogasVencidas === 1 ? "" : "s"} vencida{drogasVencidas === 1 ? "" : "s"}
            </>
          ) : null}
          {drogasVencidas > 0 && drogasPorVencer > 0 ? " · " : null}
          {drogasPorVencer > 0 ? (
            <>
              <b className="font-semibold tabular-nums">{drogasPorVencer}</b> {drogasVencidas > 0 ? "por vencer" : `droga${drogasPorVencer === 1 ? "" : "s"} por vencer`}
            </>
          ) : null}
        </>
      ),
    });
  }
  if (drogasBajoMinimo > 0) {
    avisos.push({
      key: "bajo-minimo",
      tone: "warn",
      href: "/stock?bajoMinimo=1",
      linkLabel: "Ver stock",
      content: (
        <>
          <b className="font-semibold tabular-nums">{drogasBajoMinimo}</b> droga{drogasBajoMinimo === 1 ? "" : "s"} por debajo del stock mínimo
        </>
      ),
    });
  }
  if (bannerRelevamiento && bannerRelevamiento.mostrar) {
    const { diasRestantes = 0, faltanCargar = 0, filasPlanilla = 0 } = bannerRelevamiento;
    avisos.push({
      key: "relevamiento-inicial",
      tone: diasRestantes <= 2 ? "danger" : "warn",
      href: "/partidas/existencia-inicial",
      linkLabel: "Ver existencia inicial",
      content: (
        <>
          <b className="font-semibold tabular-nums">
            {diasRestantes === 0 ? "Último día" : `Quedan ${diasRestantes} día${diasRestantes === 1 ? "" : "s"}`}
          </b>{" "}
          para el relevamiento inicial · <b className="font-semibold tabular-nums">{faltanCargar}</b> droga{faltanCargar === 1 ? "" : "s"} sin cargar · <b className="font-semibold tabular-nums">{filasPlanilla}</b> fila{filasPlanilla === 1 ? "" : "s"} en planilla
        </>
      ),
    });
  }
  // The link only makes sense for a session that can open `/archivo`
  // (`archivo.lotes.gestionar`, same permiso `app/(app)/archivo/layout.tsx`'s
  // guard requires): a session with ONLY `archivo.destruccion.gestionar`
  // would otherwise see a link that redirects it straight back out. That
  // item is hidden instead of showing a dead link (both permisos are
  // DIRECTOR_TECNICO-only today regardless).
  if (resumenDestruccionArchivo && resumenDestruccionArchivo.cantidad > 0 && puedeArchivo) {
    const { cantidad } = resumenDestruccionArchivo;
    avisos.push({
      key: "destruccion",
      tone: "warn",
      href: "/archivo",
      linkLabel: "Ver archivo",
      content: (
        <>
          <b className="font-semibold tabular-nums">{cantidad}</b> lote{cantidad === 1 ? "" : "s"} con plazo cumplido pendiente{cantidad === 1 ? "" : "s"} de destrucción
        </>
      ),
    });
  }

  const ayudaDisponible = can(session, "ayuda.consultar") && ayudaConfigurada();
  const shell = (
    <AppShell
      ayudaDisponible={ayudaDisponible}
      initialCollapsed={sidebarCollapsed}
      idleMinutes={session.sector ? AUTH_POLICY.sessionIdleMinutesSector : AUTH_POLICY.sessionIdleMinutes}
      nav={{
        usuario: `${session.usuario.nombre} ${session.usuario.apellido}`,
        farmacia: marca?.nombre ?? null,
        logoSrc: marca?.logoSrc ?? null,
        logoutAction,
        cierresPendientes: resumenCierres?.cantidad ?? 0,
        puedeAuditoria: can(session, "auditoria.ver"),
        puedeReportes,
        catalogosHref,
        puedePacientes: can(session, "pacientes.gestionar"),
        puedeProveedores: can(session, "proveedores.gestionar"),
        puedeCostosProveedor: can(session, "stock.valorizado.ver"),
        accesosHref,
        configuracionHref,
        puedeStock: can(session, "stock.ver"),
        puedeRecetas: can(session, "recetas.crear"),
        puedePreparaciones: can(session, "preparaciones.iniciar"),
        puedeLibro: can(session, "libro.ver"),
        gestionDtHref,
        entregasHref,
        puedeArchivo,
      }}
    >
      <NoticeBar avisos={avisos} />
      <main className="min-w-0 max-w-full">{children}</main>
      {/* `@modal`: intercepted routes opened as pop-ups over the current page (e.g. `(.)entregas/[recetaId]`). */}
      {modal}
    </AppShell>
  );

  // A cuenta de sector (openspec/specs/cuentas-de-sector/spec.md): the forms ask which empleado is acting for the acciones con PIN.
  // Only the acciones this account can perform: one it lacks is rejected by authorize() before any PIN matters.
  const permisosConPin = session.sector ? [...session.sector.permisosConPin].filter((permiso) => can(session, permiso)) : null;
  return permisosConPin ? <OperadorProvider permisosConPin={permisosConPin}>{shell}</OperadorProvider> : shell;
}

type AvisoTone = "warn" | "danger";

interface Aviso {
  key: string;
  tone: AvisoTone;
  /** `null` when the session cannot open the destination: the item shows without a link, never a dead one. */
  href: string | null;
  linkLabel: string;
  content: ReactNode;
}

/**
 * The app-wide notification area: one `.alert` (app/globals.css) per tone -- the red bar (danger) above the amber one
 * (warn) -- so an urgent item never repaints the routine ones. Each bar holds its pending items as segments (dot in
 * the item's tone, text, link). Nothing renders when there is nothing pending.
 */
function NoticeBar({ avisos }: { avisos: readonly Aviso[] }) {
  if (avisos.length === 0) return null;
  const tones: AvisoTone[] = ["danger", "warn"];
  return (
    <div className="notice-bar-wrap">
      {tones.map((tone) => {
        const items = avisos.filter((aviso) => aviso.tone === tone);
        if (items.length === 0) return null;
        return (
          <div key={tone} role="status" className={`alert alert-${tone} notice-bar`}>
            <ul className="notice-bar-items">
              {items.map((aviso) => (
                <li key={aviso.key} className="notice-bar-item">
                  <span aria-hidden="true" className="notice-bar-dot" data-tone={aviso.tone} />
                  <span className="min-w-0">{aviso.content}</span>
                  {aviso.href ? (
                    <Link href={aviso.href} className="notice-bar-link">
                      {aviso.linkLabel}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
