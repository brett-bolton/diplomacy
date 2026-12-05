"use client"

// Small shared UI pieces, in the "Dispatch" look: paper, ink rules, an oxblood accent.

import Link from "next/link"
import type { ButtonHTMLAttributes, ReactNode } from "react"

type Variant = "primary" | "secondary" | "ghost" | "danger"

export function Button({
  variant = "secondary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const styles: Record<Variant, string> = {
    primary: "bg-accent text-accent-text border-accent hover:opacity-90 font-semibold",
    secondary: "bg-surface text-text border-text/70 hover:bg-surface-2 font-medium",
    ghost: "bg-transparent text-text-2 border-transparent hover:bg-surface-2 hover:text-text",
    danger: "bg-danger text-accent-text border-danger hover:opacity-90 font-semibold",
  }
  return (
    <button
      {...props}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-sm border px-4 text-[17px] transition active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 ${styles[variant]} ${className}`}
    />
  )
}

/** The wax seal on the submit buttons. */
/** "‹ Home" at the top of pages reached from the home page. Tall enough to tap on a phone. */
export function HomeLink({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`-ml-1 inline-flex min-h-11 items-center px-1 text-[15px] text-accent underline-offset-[3px] hover:underline ${className}`}>
      ‹ Home
    </Link>
  )
}

export function SealIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 30 30" className={className} aria-hidden>
      <circle cx="15" cy="15" r="12" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.75" />
      <circle cx="15" cy="15" r="6" fill="currentColor" opacity="0.75" />
    </svg>
  )
}

export function Card({ children, className = "", tone = "default" }: { children: ReactNode; className?: string; tone?: "default" | "success" }) {
  const toneCls = tone === "success" ? "border-success/60 bg-success-soft" : "border-line bg-surface"
  return <div className={`rounded-sm border transition-colors ${toneCls} ${className}`}>{children}</div>
}

/** A map in a double-ruled frame, like an engraved atlas plate. */
export function Plate({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`border border-text bg-surface p-[3px] ${className}`}>
      <div className="overflow-hidden border border-[var(--map-line)]">{children}</div>
    </div>
  )
}

export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "accent" | "warning" | "danger" | "success" }) {
  const tones = {
    neutral: "bg-surface-2 text-text-2",
    accent: "bg-accent-soft text-accent",
    warning: "bg-warning-soft text-warning",
    danger: "bg-danger-soft text-danger",
    success: "bg-success-soft text-success",
  }
  return <span className={`inline-flex items-center rounded-sm px-2 py-0.5 text-[13px] italic ${tones[tone]}`}>{children}</span>
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="text-sm text-danger">
      {children}
    </p>
  )
}

/** A bottom sheet / modal that lives in normal flow on top of everything. */
export function Sheet({ open, onClose, title, eyebrow, children }: { open: boolean; onClose: () => void; title: string; eyebrow?: string; children: ReactNode }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-[#1f1a14]/40 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label={title}
        className="safe-bottom max-h-[85dvh] w-full max-w-md overflow-y-auto border-t border-text bg-surface px-4 pt-4 shadow-[0_-3px_0_-2px_var(--text),0_-12px_30px_rgb(31_26_20/0.14)] sm:border sm:pb-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-4">
          <div className="min-w-0">
            {eyebrow ? <p className="text-[11px] uppercase tracking-[0.16em] text-text-3">{eyebrow}</p> : null}
            <h2 className="font-display text-[26px] font-semibold leading-tight">{title}</h2>
          </div>
          <button onClick={onClose} className="min-h-11 shrink-0 px-1 text-[16px] text-accent underline underline-offset-[3px]" aria-label="Close">
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** A list of choices: ruled rows, like lines in a ledger. */
export function ChoiceList({ children, className = "", ...rest }: { children: ReactNode; className?: string; role?: string; "aria-label"?: string }) {
  return (
    <div className={`grid border-t border-line ${className}`} {...rest}>
      {children}
    </div>
  )
}

export function Choice({
  children,
  onClick,
  selected,
  hint,
  boxed = false,
}: {
  children: ReactNode
  onClick: () => void
  selected?: boolean
  hint?: ReactNode
  /** A small box (for side-by-side choices) instead of a ruled row. */
  boxed?: boolean
}) {
  const look = boxed
    ? `rounded-sm border px-3 ${selected ? "border-accent bg-accent-soft text-accent font-semibold" : "border-line bg-surface hover:bg-surface-2"}`
    : `border-b border-line px-1 ${selected ? "text-accent font-semibold" : "hover:bg-surface-2"}`
  return (
    <button
      onClick={onClick}
      aria-pressed={selected === undefined ? undefined : selected}
      className={`flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left text-[17px] transition-colors ${look}`}
    >
      <span className="flex items-center gap-2">
        {selected && !boxed ? <span aria-hidden>✓</span> : null}
        {children}
      </span>
      {hint ? <span className="shrink-0 text-[14px] italic text-text-2">{hint}</span> : null}
    </button>
  )
}

/** The section tabs: underlined, not pills. */
export function tabClass(active: boolean) {
  return `-mb-px inline-flex min-h-11 items-center border-b-2 text-[17px] ${active ? "border-accent font-semibold text-text" : "border-transparent text-text-2 hover:text-text"}`
}
