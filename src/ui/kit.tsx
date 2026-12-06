"use client"

// Small shared UI pieces, in the "Dispatch" look: paper, ink rules, an oxblood accent.

import Link from "next/link"
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react"

export type ButtonVariant = "primary" | "secondary" | "accent" | "ghost" | "danger"

/** Each look as [fill and edge, ink, weight]. */
const BUTTON_LOOK: Record<ButtonVariant, [string, string, string]> = {
  primary: ["border-accent bg-accent hover:opacity-90", "text-accent-text", "font-semibold"],
  secondary: ["border-text/70 bg-surface hover:bg-surface-2", "text-text", "font-medium"],
  // A secondary button picked out in the accent color: a suggestion, not the main action.
  accent: ["border-accent bg-surface hover:bg-accent-soft", "text-accent", "font-medium"],
  ghost: ["border-transparent bg-transparent hover:bg-surface-2", "text-text-2 hover:text-text", ""],
  danger: ["border-danger bg-danger hover:opacity-90", "text-accent-text", "font-semibold"],
}

/**
 * The classes of a Button. Put them on a link that should look like a button
 * (`<Link className={buttonClass("primary")}>`); never nest a Button in a link.
 *
 * `className` may replace the side padding (`px-2`), the text size (`text-sm`),
 * the ink (`text-danger`) or the height (`min-h-[50px]`). Tailwind applies two
 * classes for the same property in its own order, not the order they are
 * written in, so the default is left out when a replacement is given.
 */
export function buttonClass(variant: ButtonVariant = "secondary", className = "") {
  const given = (re: RegExp) => re.test(className)
  const [fill, ink, weight] = BUTTON_LOOK[variant]
  return [
    "inline-flex items-center justify-center gap-2 rounded-sm border transition active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50",
    given(/(^|\s)min-h-/) ? "" : "min-h-11",
    given(/(^|\s)px-/) ? "" : "px-4",
    given(/(^|\s)text-(xs|sm)(\s|$)/) ? "" : "text-base",
    fill,
    given(/(^|\s)text-(danger|accent|success|warning)(\s|$)/) ? "" : ink,
    weight,
    className,
  ]
    .filter(Boolean)
    .join(" ")
}

export function Button({ variant = "secondary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button {...props} className={buttonClass(variant, className)} />
}

/** A text link that stands alone: always underlined, and tall enough to tap on a phone. */
export const linkCls = "inline-flex min-h-11 items-center text-sm text-accent underline underline-offset-[3px]"

/** "‹ Home" at the top of pages reached from the home page. */
export function HomeLink({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`${linkCls} -ml-1 px-1 ${className}`}>
      ‹ Home
    </Link>
  )
}

/** The wax seal on the submit buttons. */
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
  return <span className={`inline-flex items-center rounded-sm px-2 py-0.5 text-xs italic ${tones[tone]}`}>{children}</span>
}

/**
 * An on/off switch. The track is 28px high; the button around it is 44px, so
 * it is easy to hit with a thumb without making its row taller.
 */
export function Switch({ checked, onChange, disabled, labelledBy }: { checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; labelledBy: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="-my-2 -mr-1 inline-flex h-11 w-14 shrink-0 items-center justify-center disabled:opacity-50"
    >
      <span className={`relative block h-7 w-12 rounded-full border transition ${checked ? "border-accent bg-accent" : "border-line-strong bg-surface-2"}`}>
        <span className={`absolute top-0.5 h-5.5 w-5.5 rounded-full bg-[var(--knob)] shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
      </span>
    </button>
  )
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="text-sm text-danger">
      {children}
    </p>
  )
}

/** Every `input` and `select`. (No text size: globals.css sets fields to 16px so iOS doesn't zoom.) */
export const inputCls = "min-h-11 w-full rounded-sm border border-line-strong bg-surface px-3 aria-[invalid=true]:border-danger"

/** The note under a field that still needs filling in. */
export function FieldError({ children }: { children: ReactNode }) {
  return <span className="mt-1 block text-sm text-danger">{children}</span>
}

/** After a failed submit: put the cursor in the first field that still needs filling in (it scrolls into view). */
export function focusFirstInvalid() {
  // After React has drawn the marks. (A timeout, not an animation frame: those don't run in a background tab.)
  setTimeout(() => document.querySelector<HTMLElement>('input[aria-invalid="true"]')?.focus(), 0)
}

/**
 * Named options side by side: two or three across (four wrap to two rows; the
 * six player counts share one row). Every option is 44px high. `label` names
 * the group for a screen reader.
 */
export function Segmented<T extends string | number | boolean>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: ReactNode }[]
  value: T
  onChange: (v: T) => void
  label: string
}) {
  const cols = options.length === 3 ? "grid-cols-3" : options.length > 4 ? "grid-cols-6" : "grid-cols-2"
  return (
    <div className={`grid gap-2 ${cols}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`min-h-11 rounded-sm border px-2 text-sm leading-tight transition-colors ${value === o.value ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line bg-surface hover:bg-surface-2"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** The one loading state: a single line. */
export function Loading({ className = "" }: { className?: string }) {
  return <p className={`text-text-2 ${className}`}>Loading…</p>
}

/** A whole screen that is one message: loading by default, or an error. `home` adds the way back. */
export function MessageScreen({ children, home = false }: { children?: ReactNode; home?: boolean }) {
  return (
    <main className="safe-top safe-bottom mx-auto w-full max-w-md flex-1 space-y-3 px-4 py-8">
      {home ? <HomeLink /> : null}
      <Card className="p-5 text-text-2">{children ?? <Loading />}</Card>
    </main>
  )
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * A bottom sheet / modal on top of everything. While it is open the page
 * behind doesn't scroll, the keyboard stays inside it (Escape closes it), and
 * closing it puts the focus back where it was.
 */
export function Sheet({ open, onClose, title, eyebrow, children }: { open: boolean; onClose: () => void; title: string; eyebrow?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const { overflow } = document.body.style
    document.body.style.overflow = "hidden"
    box.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close.current()
      if (e.key !== "Tab" || !box.current) return
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
      const first = items[0]
      const last = items[items.length - 1]
      const at = document.activeElement
      if (!first) e.preventDefault()
      else if (e.shiftKey && (at === first || at === box.current)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (at === last || !box.current.contains(at))) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener("keydown", onKey)
    return () => {
      document.body.style.overflow = overflow
      document.removeEventListener("keydown", onKey)
      opener?.focus()
    }
  }, [open])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center overscroll-contain bg-[var(--scrim)] sm:items-center" onClick={onClose}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="safe-bottom max-h-[85dvh] w-full max-w-md overflow-y-auto overscroll-contain border-t border-text bg-surface px-4 pt-4 shadow-[0_-3px_0_-2px_var(--text),0_-12px_30px_var(--shadow)] outline-none sm:border sm:pb-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-4">
          <div className="min-w-0">
            {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
            <h2 className="font-display text-[26px] font-semibold leading-tight">{title}</h2>
          </div>
          <button onClick={onClose} className={`${linkCls} shrink-0 px-1`}>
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

export function Choice({ children, onClick, selected, hint }: { children: ReactNode; onClick: () => void; selected?: boolean; hint?: ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={selected === undefined ? undefined : selected}
      className={`flex min-h-12 w-full items-center justify-between gap-3 border-b border-line px-1 py-2 text-left text-base transition-colors ${selected ? "font-semibold text-accent" : "hover:bg-surface-2"}`}
    >
      <span className="flex items-center gap-2">
        {selected ? <span aria-hidden>✓</span> : null}
        {children}
      </span>
      {hint ? <span className="shrink-0 text-sm italic text-text-2">{hint}</span> : null}
    </button>
  )
}

/** The section tabs: underlined, not pills. */
export function tabClass(active: boolean) {
  return `-mb-px inline-flex min-h-11 items-center border-b-2 text-base ${active ? "border-accent font-semibold text-text" : "border-transparent text-text-2 hover:text-text"}`
}
