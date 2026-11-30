"use client";

/**
 * Main navigation for every authenticated route: a small client island for usePathname() only (marks the
 * current section with aria-current); link visibility is computed server-side, as in `./section-tabs.tsx`.
 *
 * Visual identity 1a: fixed sidebar grouped by workflow (operación,
 * registro legal, gestión, administración). Below `lg` it collapses into a
 * top bar with a menu button that opens the same sidebar as a drawer.
 * Entries backed by tabbed sub-sections (Catálogos, Usuarios y accesos,
 * Configuración) link to the FIRST sub-section the session can reach,
 * computed server-side from `app/(app)/nav-sections.ts`.
 *
 * On desktop the sidebar can be collapsed into a slim rail that keeps one
 * icon per entry (label in a tooltip); the mobile drawer has no rail. The
 * state is owned by `./app-shell.tsx` (which also moves the content gutter). The
 * glass look is pure CSS (`.glass-panel`, `.glass-pill` in globals.css): no JS,
 * no SVG filters, and only `translate`/`visibility` are animated.
 */
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";
import {
  Archive,
  BookOpen,
  CalendarCheck,
  ChartColumn,
  FileText,
  FlaskConical,
  House,
  LibraryBig,
  LogOut,
  Menu,
  Package,
  PackageCheck,
  PackageSearch,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Tags,
  Truck,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

export interface SidebarNavProps {
  usuario: string;
  farmacia: string | null;
  /** Openspec: openspec/specs/logo-farmacia/spec.md. */
  logoSrc: string | null;
  logoutAction: () => Promise<void>;
  cierresPendientes: number;
  puedeAuditoria: boolean;
  puedeReportes: boolean;
  catalogosHref: string | null;
  puedePacientes: boolean;
  puedeProveedores: boolean;
  puedeCostosProveedor: boolean;
  accesosHref: string | null;
  configuracionHref: string | null;
  puedeStock: boolean;
  puedeRecetas: boolean;
  puedePreparaciones: boolean;
  puedeLibro: boolean;
  gestionDtHref: string | null;
  entregasHref: string | null;
  puedeArchivo: boolean;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
}

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  badge?: number;
}

/** Rail tooltip: label + viewport `top` of the hovered/focused icon (fixed-positioned, so the rail's scroll box never clips it). */
interface RailTip {
  label: string;
  top: number;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

export function SidebarNav(props: SidebarNavProps) {
  const pathname = usePathname();
  // The mobile drawer remembers the route it was opened on, so navigating
  // anywhere closes it without an effect.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const open = openedAt === pathname;
  const setOpen = (value: boolean) => setOpenedAt(value ? pathname : null);

  // Each desktop toggle button disappears when it is used (the aside turns `invisible`, the rail unmounts), which would drop keyboard focus on <body>.
  // The button sets which counterpart should take focus; the effect applies it once the new state is committed. Stays null on first render and for
  // changes that did not come from these buttons, so focus is never stolen.
  const collapseButtonRef = useRef<HTMLButtonElement>(null);
  const expandButtonRef = useRef<HTMLButtonElement>(null);
  const focusAfterToggle = useRef<"collapse-button" | "expand-button" | null>(null);
  const { collapsed } = props;

  useEffect(() => {
    const target = focusAfterToggle.current;
    focusAfterToggle.current = null;
    if (target === "expand-button") expandButtonRef.current?.focus();
    else if (target === "collapse-button") collapseButtonRef.current?.focus();
  }, [collapsed]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenedAt(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function collapseSidebar() {
    focusAfterToggle.current = "expand-button";
    props.onCollapsedChange(true);
  }

  function expandSidebar() {
    focusAfterToggle.current = "collapse-button";
    props.onCollapsedChange(false);
  }

  const groups = buildGroups(props, pathname);

  return (
    <>
      <div className="glass sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-zinc-200/70 px-4 lg:hidden dark:border-zinc-800/70">
        <button type="button" onClick={() => setOpen(true)} aria-label="Abrir menú" aria-expanded={open} aria-controls="app-sidebar" className="glass-icon-btn -ml-1.5 shrink-0">
          <Menu className="size-5" aria-hidden />
        </button>
        <Brand farmacia={props.farmacia} logoSrc={props.logoSrc} compact />
      </div>

      {open ? <div className="fixed inset-0 z-40 bg-zinc-900/30 lg:hidden" onClick={() => setOpen(false)} aria-hidden /> : null}

      {/* Desktop collapsed rail: one icon per section (label in a tooltip), in its own gutter so it never overlaps page content. */}
      {props.collapsed ? <CollapsedRail groups={groups} usuario={props.usuario} logoutAction={props.logoutAction} expandButtonRef={expandButtonRef} onExpand={expandSidebar} /> : null}

      <aside
        id="app-sidebar"
        // `visibility` flips at once when showing (so the toggle effect can focus inside right away) and only after the 200ms slide when hiding.
        className={`glass-panel fixed inset-y-2 left-2 z-50 flex w-60 flex-col motion-reduce:transition-none! lg:inset-y-3 lg:left-3 ${open ? "visible translate-x-0 [transition:translate_200ms_ease-out,visibility_0s]" : "invisible -translate-x-[calc(100%+1rem)] [transition:translate_200ms_ease-out,visibility_0s_linear_200ms]"} ${props.collapsed ? "lg:invisible lg:-translate-x-[calc(100%+1rem)] lg:[transition:translate_200ms_ease-out,visibility_0s_linear_200ms]" : "lg:visible lg:translate-x-0 lg:[transition:translate_200ms_ease-out,visibility_0s]"}`}
      >
        {/* The buttons are absolutely positioned so the brand is centered on the whole sidebar width. */}
        <div className="relative flex shrink-0 justify-center px-10 pb-2 pt-4">
          <Brand farmacia={props.farmacia} logoSrc={props.logoSrc} />
          <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar menú" className="glass-icon-btn absolute right-2.5 top-3 lg:hidden">
            <X className="size-5" aria-hidden />
          </button>
          <button ref={collapseButtonRef} type="button" onClick={collapseSidebar} aria-label="Contraer barra lateral" title="Contraer barra lateral" aria-expanded aria-controls="app-sidebar" className="glass-icon-btn absolute right-2.5 top-3 hidden lg:inline-flex">
            <PanelLeftClose className="size-4" aria-hidden />
          </button>
        </div>

        <nav aria-label="Navegación principal" className="flex-1 overflow-y-auto px-3 pb-4">
          {groups.map((group) => (
            <div key={group.label} className="mt-4 first:mt-2">
              <p className="px-2.5 pb-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-zinc-400">{group.label}</p>
              <ul className="flex flex-col gap-0.5">
                {group.items.map((item) => (
                  <li key={item.href}>
                    <NavLink item={item} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-emerald-900/[0.07] p-3 shadow-[inset_0_1px_0_rgb(255_255_255/0.55)] dark:border-zinc-800">
          <div className="flex items-center gap-2.5 px-1.5">
            {/* Avatar + name open "Mi cuenta" (`/cuenta`: contraseña y PIN). */}
            <Link
              href="/cuenta"
              aria-current={pathname === "/cuenta" ? "page" : undefined}
              title="Mi cuenta"
              className="-mx-1.5 flex min-w-0 flex-1 items-center gap-2.5 rounded-[10px] px-1.5 py-1 transition-colors duration-100 hover:bg-white/60 dark:hover:bg-white/5"
            >
              <span className="glass-pill flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-emerald-800 dark:text-emerald-300">{initials(props.usuario)}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-800 dark:text-zinc-200">{props.usuario}</span>
            </Link>
            <form action={props.logoutAction}>
              <button type="submit" aria-label="Cerrar sesión" title="Cerrar sesión" className="glass-icon-btn">
                <LogOut className="size-4" aria-hidden />
              </button>
            </form>
          </div>
        </div>
      </aside>
    </>
  );
}

/** The farmacia's logo, large and centered in the sidebar, or logo-only in the mobile top bar (`compact`). */
function Brand({ farmacia, logoSrc, compact = false }: { farmacia: string | null; logoSrc: string | null; compact?: boolean }) {
  if (compact) {
    return (
      <Link href="/" title={farmacia ?? undefined} aria-label={farmacia ?? "Inicio"} className="flex min-w-0 items-center">
        <span className={`flex h-10 shrink-0 items-center justify-center rounded-md dark:bg-white ${logoSrc ? "w-36" : "w-10"}`}>
          {logoSrc ? (
            <Image src={logoSrc} alt="" width={144} height={40} unoptimized priority className="size-full object-contain object-left" />
          ) : (
            <Image src="/logo.png" alt="" width={36} height={36} priority className="size-9 object-contain" />
          )}
        </span>
      </Link>
    );
  }

  return (
    <Link href="/" title={farmacia ?? undefined} className="flex min-w-0 max-w-full flex-col items-center gap-2 text-center">
      {/* Wide box: a horizontal logo (wordmark) fills the width instead of shrinking to a square's. */}
      <span className="flex h-14 w-40 max-w-full shrink-0 items-center justify-center rounded-lg dark:bg-white">
        {/* The tenant's logo sits behind the session cookie, which the image optimizer would not send: `unoptimized`. */}
        {logoSrc ? <Image src={logoSrc} alt="" width={160} height={56} unoptimized priority className="size-full object-contain" /> : <Image src="/logo.png" alt="" width={52} height={52} priority />}
      </span>
      {/* One line only: a long name is cut with an ellipsis (the full name is the link's title). */}
      {farmacia ? <span className="max-w-full truncate text-sm font-semibold leading-tight text-zinc-900 dark:text-zinc-100">{farmacia}</span> : null}
    </Link>
  );
}

function CollapsedRail({ groups, usuario, logoutAction, onExpand, expandButtonRef }: { groups: NavGroup[]; usuario: string; logoutAction: () => Promise<void>; onExpand: () => void; expandButtonRef: RefObject<HTMLButtonElement | null> }) {
  const [tip, setTip] = useState<RailTip | null>(null);

  // Mouse and keyboard focus both show the tooltip, anchored to the element's vertical center.
  const tipHandlers = (label: string) => ({
    onMouseEnter: (e: { currentTarget: HTMLElement }) => setTip(tipFor(e.currentTarget, label)),
    onMouseLeave: () => setTip(null),
    onFocus: (e: { currentTarget: HTMLElement }) => setTip(tipFor(e.currentTarget, label)),
    onBlur: () => setTip(null),
  });

  return (
    <>
      <div className="glass-panel fixed inset-y-3 left-3 z-40 hidden w-12 flex-col items-center lg:flex">
        <div className="flex h-14 shrink-0 items-center">
          <button ref={expandButtonRef} type="button" onClick={onExpand} aria-label="Expandir barra lateral" aria-expanded={false} aria-controls="app-sidebar" className="glass-pill glass-icon-btn text-zinc-700" {...tipHandlers("Expandir barra lateral")}>
            <PanelLeftOpen className="size-4" aria-hidden />
          </button>
        </div>

        <nav aria-label="Navegación principal" className="flex w-full flex-1 flex-col items-center overflow-y-auto pb-2" onScroll={() => setTip(null)}>
          {groups.map((group) => (
            <ul key={group.label} aria-label={group.label} className="flex w-full flex-col items-center gap-0.5 border-t border-emerald-900/[0.07] py-2 first:border-t-0 first:pt-0 dark:border-zinc-800">
              {group.items.map((item) => {
                const Icon = item.icon;
                const label = item.badge ? `${item.label} (${item.badge} pendientes)` : item.label;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={item.active ? "page" : undefined}
                      aria-label={label}
                      className={`relative flex size-9 items-center justify-center rounded-[10px] ${item.active ? "glass-pill text-emerald-800 dark:text-emerald-300" : "text-zinc-500 transition-colors duration-100 hover:bg-white/60 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100"}`}
                      {...tipHandlers(label)}
                    >
                      <Icon className="size-4" aria-hidden />
                      {item.badge ? <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-amber-500" aria-hidden /> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          ))}
        </nav>

        <div className="flex shrink-0 flex-col items-center gap-1 border-t border-emerald-900/[0.07] py-2 dark:border-zinc-800">
          <Link
            href="/cuenta"
            aria-label={`Mi cuenta (${usuario})`}
            className="glass-pill flex size-8 items-center justify-center rounded-full text-xs font-semibold text-emerald-800 dark:text-emerald-300"
            {...tipHandlers(`Mi cuenta (${usuario})`)}
          >
            {initials(usuario)}
          </Link>
          <form action={logoutAction}>
            <button type="submit" aria-label={`Cerrar sesión (${usuario})`} className="glass-icon-btn" {...tipHandlers(`Cerrar sesión (${usuario})`)}>
              <LogOut className="size-4" aria-hidden />
            </button>
          </form>
        </div>
      </div>

      {/* Outside `.glass-panel` on purpose: its backdrop-filter would become the containing block of a fixed child and offset it. */}
      {tip ? (
        <span role="tooltip" aria-hidden className="pointer-events-none fixed left-[4.25rem] z-50 -translate-y-1/2 whitespace-nowrap rounded-md bg-zinc-900 px-2 py-1 text-xs font-medium text-white shadow-md dark:bg-zinc-100 dark:text-zinc-900" style={{ top: tip.top }}>
          {tip.label}
        </span>
      ) : null}
    </>
  );
}

function tipFor(el: HTMLElement, label: string): RailTip {
  const rect = el.getBoundingClientRect();
  return { label, top: rect.top + rect.height / 2 };
}

function NavLink({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={item.active ? "page" : undefined}
      className={
        item.active
          ? "glass-pill flex items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-sm font-medium text-emerald-800 dark:text-emerald-300"
          : "flex items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-sm text-zinc-600 transition-colors duration-100 hover:bg-white/60 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100"
      }
    >
      <Icon className="size-4 shrink-0 opacity-80" aria-hidden />
      <span className="flex-1 truncate">{item.label}</span>
      {item.badge ? (
        <span className="font-mono text-[11px] font-medium text-amber-600 dark:text-amber-400" aria-label={`${item.badge} pendientes`}>
          {item.badge}
        </span>
      ) : null}
    </Link>
  );
}

function buildGroups(p: SidebarNavProps, pathname: string): NavGroup[] {
  const operacion: NavItem[] = [{ href: "/", label: "Inicio", icon: House, active: pathname === "/" }];
  if (p.puedeRecetas) operacion.push({ href: "/recetas", label: "Recetas", icon: FileText, active: pathname.startsWith("/recetas") });
  if (p.puedePreparaciones) operacion.push({ href: "/preparaciones", label: "Preparaciones", icon: FlaskConical, active: pathname.startsWith("/preparaciones") });
  if (p.puedeStock) {
    // `/stock/ajustes/**` and `/partidas` (plus its "Nuevo ingreso", `/partidas/ingresar`) have their own entries, so they must not light up "Stock" too.
    const enAjustes = pathname === "/stock/ajustes" || pathname.startsWith("/stock/ajustes/");
    const enHistorial = pathname === "/partidas" || pathname.startsWith("/partidas/") || pathname === "/partidas/ingresar";
    operacion.push({ href: "/stock", label: "Stock", icon: Package, active: pathname.startsWith("/stock") && !enAjustes && !enHistorial });
    operacion.push({ href: "/partidas", label: "Partidas", icon: PackageSearch, active: enHistorial });
    operacion.push({ href: "/stock/ajustes", label: "Ajuste de Stock", icon: SlidersHorizontal, active: enAjustes });
  }
  if (p.entregasHref) operacion.push({ href: p.entregasHref, label: "Entregas", icon: PackageCheck, active: pathname.startsWith("/entregas") });

  const registro: NavItem[] = [];
  if (p.gestionDtHref) registro.push({ href: p.gestionDtHref, label: "Gestión DT", icon: CalendarCheck, active: pathname.startsWith("/cierres"), badge: p.cierresPendientes });
  if (p.puedeLibro) registro.push({ href: "/libro", label: "Libro Recetario", icon: BookOpen, active: pathname.startsWith("/libro") });
  if (p.puedeArchivo) registro.push({ href: "/archivo", label: "Archivo de recetas", icon: Archive, active: pathname.startsWith("/archivo") });

  const gestion: NavItem[] = [];
  if (p.catalogosHref) gestion.push({ href: p.catalogosHref, label: "Catálogos", icon: LibraryBig, active: pathname.startsWith("/catalogos") });
  if (p.puedePacientes) gestion.push({ href: "/clientes", label: "Clientes", icon: Users, active: pathname.startsWith("/clientes") });
  if (p.puedeProveedores) gestion.push({ href: "/proveedores", label: "Proveedores", icon: Truck, active: pathname.startsWith("/proveedores") });
  if (p.puedeCostosProveedor) gestion.push({ href: "/costos-proveedor", label: "Costos de proveedores", icon: Tags, active: pathname.startsWith("/costos-proveedor") });
  if (p.puedeReportes) gestion.push({ href: "/reportes", label: "Reportes", icon: ChartColumn, active: pathname.startsWith("/reportes") });
  if (p.puedeAuditoria) gestion.push({ href: "/auditoria", label: "Auditoría", icon: ShieldCheck, active: pathname === "/auditoria" || pathname.startsWith("/auditoria/") });

  const administracion: NavItem[] = [];
  if (p.accesosHref) administracion.push({ href: p.accesosHref, label: "Usuarios y accesos", icon: UserCog, active: pathname.startsWith("/admin/accesos") });
  if (p.configuracionHref) administracion.push({ href: p.configuracionHref, label: "Configuración", icon: Settings, active: pathname.startsWith("/admin/configuracion") });

  return [
    { label: "Operación", items: operacion },
    { label: "Registro legal", items: registro },
    { label: "Gestión", items: gestion },
    { label: "Administración", items: administracion },
  ].filter((group) => group.items.length > 0);
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}
