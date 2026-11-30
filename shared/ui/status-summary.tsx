/**
 * Per-estado overview and filter tabs for list pages; secondary (terminal)
 * estados render quieter and outside the meter.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import type { BadgeTone } from "./status-badge";
import { LinkPending } from "./link-pending";

type Unit = readonly [singular: string, plural: string];

export interface StatusSummaryItem {
  key: string;
  label: string;
  count: number;
  href: string;
  active: boolean;
  tone: BadgeTone;
  secondary?: boolean;
  unit?: Unit;
}

export interface StatusSummaryProps {
  label: string;
  headline?: { value: number; label: string; caption?: ReactNode };
  all: { label: string; count?: number; href: string; active: boolean };
  items: readonly StatusSummaryItem[];
  note?: ReactNode;
  unit: Unit;
  control?: ReactNode;
}

const numberFormat = new Intl.NumberFormat("es-AR");

export function StatusSummary({ label, headline, all, items, note, unit, control }: StatusSummaryProps) {
  const work = items.filter((item) => !item.secondary);
  const history = items.filter((item) => item.secondary);
  const workTotal = work.reduce((sum, item) => sum + item.count, 0);
  const describe = (count: number, u: Unit = unit) => `${numberFormat.format(count)} ${count === 1 ? u[0] : u[1]}`;

  return (
    <section className="status-summary" data-plain={headline ? undefined : ""} aria-label={headline ? "Resumen por estado" : label}>
      {headline ? (
        <div className="status-summary-lead">
          {control}
          <div>
            <p className="status-summary-value">{numberFormat.format(headline.value)}</p>
            <p className="mt-1.5 text-sm font-medium text-zinc-900">{headline.label}</p>
            {headline.caption ? <p className="text-xs text-zinc-500">{headline.caption}</p> : null}
          </div>
          {workTotal > 0 ? (
            <div className="meter" role="img" aria-label={work.map((item) => `${item.label}: ${describe(item.count, item.unit)}`).join(", ")}>
              {work
                .filter((item) => item.count > 0)
                .map((item) => (
                  <span key={item.key} className={`tone-${item.tone}`} style={{ flexGrow: item.count }} title={`${item.label}: ${describe(item.count, item.unit)}`} />
                ))}
            </div>
          ) : null}
          {note ? <p className="text-xs leading-snug text-zinc-500">{note}</p> : null}
        </div>
      ) : null}

      <div className="min-w-0">
        <nav aria-label={label} className="status-tabs">
          <Tab label={all.label} count={all.count} href={all.href} active={all.active} srCount={all.count !== undefined ? describe(all.count) : undefined} />
          {[...work, ...history].map(({ key, unit: itemUnit, ...item }) => (
            <Tab key={key} {...item} srCount={describe(item.count, itemUnit)} />
          ))}
        </nav>
        {!headline && note ? <p className="border-t border-zinc-100 px-4 py-2.5 text-xs text-zinc-600">{note}</p> : null}
      </div>
    </section>
  );
}

interface TabProps {
  label: string;
  count?: number;
  href: string;
  active: boolean;
  tone?: BadgeTone;
  secondary?: boolean;
  srCount?: string;
}

function Tab({ label, count, href, active, tone, secondary, srCount }: TabProps) {
  return (
    <Link href={href} scroll={false} className="status-tab" aria-current={active ? "page" : undefined} data-secondary={secondary || undefined}>
      <span className="status-tab-label">
        {tone ? <span aria-hidden className={`swatch tone-${tone}`} /> : null}
        {label}
      </span>
      {count !== undefined ? (
        <span className="status-tab-count" aria-hidden>
          {numberFormat.format(count)}
        </span>
      ) : (
        <span className="status-tab-count text-zinc-400" aria-hidden>
          &nbsp;
        </span>
      )}
      {srCount ? <span className="sr-only">{srCount}</span> : null}
      <LinkPending />
    </Link>
  );
}
