"use client";

/**
 * Client frame for authenticated routes: owns desktop sidebar collapsed state (initialized from server-read cookie
 * to avoid layout flash) while `children` stay server-rendered.
 */
import type { ReactNode } from "react";
import { useState } from "react";
import { SidebarNav, type SidebarNavProps } from "./sidebar-nav";
import { SIDEBAR_COLLAPSED_COOKIE } from "./sidebar-state";
import { VigilanteInactividad } from "./vigilante-inactividad";
import { ChatAyudaContainer } from "@/modules/ayuda/ui/chat-ayuda-container";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function AppShell({
  nav,
  initialCollapsed,
  idleMinutes,
  ayudaDisponible = false,
  children,
}: {
  nav: Omit<SidebarNavProps, "collapsed" | "onCollapsedChange">;
  initialCollapsed: boolean;
  idleMinutes: number;
  ayudaDisponible?: boolean;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  function changeCollapsed(value: boolean) {
    setCollapsed(value);
    document.cookie = `${SIDEBAR_COLLAPSED_COOKIE}=${value ? "1" : "0"}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
  }

  return (
    <div className={`min-h-screen w-full min-w-0 max-w-full overflow-x-clip ${collapsed ? "lg:pl-18" : "lg:pl-66"}`}>
      {/* Static glow behind the floating sidebar panel; spans the panel + its gutter only, so page content stays clean and the layer stays small. */}
      <div aria-hidden className={`app-backdrop hidden lg:block ${collapsed ? "lg:w-18" : "lg:w-66"}`} />
      <VigilanteInactividad idleMinutes={idleMinutes} />
      <SidebarNav {...nav} collapsed={collapsed} onCollapsedChange={changeCollapsed} />
      {children}
      {ayudaDisponible ? <ChatAyudaContainer /> : null}
    </div>
  );
}
