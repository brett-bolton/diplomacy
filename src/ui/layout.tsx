"use client"

// Laptop layouts. Phones get one column, as before; from the `lg` breakpoint
// (1024px) screens split into two columns.

import type { ReactNode } from "react"

/**
 * A map screen. Phone: `top`, the map, then the rest. Laptop: the map on the
 * left, sized to fit the screen and kept in view, with `top` and the rest in a
 * column on the right. Set `--sticky-top` on an ancestor to clear a sticky header.
 */
export function MapLayout({ top, map, children }: { top?: ReactNode; map: ReactNode; children?: ReactNode }) {
  return (
    <div className="space-y-3 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(320px,390px)] lg:grid-rows-[auto_1fr] lg:gap-x-6 lg:gap-y-3 lg:space-y-0">
      {top ? <div className="min-w-0 space-y-3 empty:hidden lg:col-start-2 lg:row-start-1">{top}</div> : null}
      <div className="min-w-0 lg:sticky lg:top-[var(--sticky-top,1rem)] lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:self-start">
        {/* The map is 610×560, plus the supply-center strip under it: cap its width so all of it fits below the header. */}
        <div className="mx-auto lg:max-w-[calc((100dvh_-_var(--sticky-top,1rem)_-_4.5rem)_*_1.09)]">{map}</div>
      </div>
      <div className={`min-w-0 space-y-3 lg:col-start-2 ${top ? "lg:row-start-2" : "lg:row-span-2 lg:row-start-1"}`}>{children}</div>
    </div>
  )
}

/**
 * The new-game form. Phone: the cards, then the Create button. Laptop: the
 * cards on the left, and on the right a summary of the choices kept in view
 * with the Create button under it.
 */
export function FormWithSummary({ children, summary, action }: { children: ReactNode; summary: { label: string; value: ReactNode }[]; action: ReactNode }) {
  return (
    <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-8 lg:space-y-0">
      <div className="min-w-0 space-y-4">{children}</div>
      <aside className="space-y-3 lg:sticky lg:top-8">
        <div className="hidden rounded-sm border border-line bg-surface p-4 lg:block">
          <h2 className="font-display text-lg font-semibold">Your game</h2>
          <dl className="mt-2 divide-y divide-line text-[15px]">
            {summary.map((row) => (
              <div key={row.label} className="flex items-baseline justify-between gap-4 py-2">
                <dt className="shrink-0 text-text-2">{row.label}</dt>
                <dd className="min-w-0 text-right">{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
        {action}
      </aside>
    </div>
  )
}

/** A summary value that is still the default, or not filled in yet. */
export function Unset({ children }: { children: ReactNode }) {
  return <span className="text-text-3">{children}</span>
}

/**
 * Two columns on a laptop. On a phone the columns dissolve (`display: contents`)
 * so their items can be put in any order with `order-*` classes.
 */
export function Columns({ left, right, className = "" }: { left: ReactNode; right: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start lg:gap-6 ${className}`}>
      <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4">{left}</div>
      <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4">{right}</div>
    </div>
  )
}
