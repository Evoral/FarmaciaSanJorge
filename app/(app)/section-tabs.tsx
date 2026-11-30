"use client";

/** Client tab nav: receives pre-filtered links from `./nav-sections.ts` and only uses `usePathname()` to mark the active tab. */
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SectionLink } from "./nav-sections";

export interface SectionTabsProps {
  ariaLabel: string;
  links: readonly SectionLink[];
}

export function SectionTabs({ ariaLabel, links }: SectionTabsProps) {
  const pathname = usePathname();

  if (links.length === 0) return null;

  return (
    <nav aria-label={ariaLabel} className="tab-nav">
      {links.map((link) => {
        const isActive = pathname === link.href || (!link.exact && pathname.startsWith(`${link.href}/`));
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={isActive ? "page" : undefined}
            className="tab"
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
