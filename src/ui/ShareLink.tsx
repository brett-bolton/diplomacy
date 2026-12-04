"use client"

import QRCode from "qrcode"
import { useMemo, useState, useSyncExternalStore } from "react"

const noSubscribe = () => () => {}
const linkBtn =
  "inline-flex min-h-11 items-center justify-center rounded-sm border border-text/70 bg-surface px-3 text-[17px] font-medium text-text transition hover:bg-surface-2 active:translate-y-px"

/** A QR code drawn as one SVG path (synchronous, so it renders with the page). */
export function QrCode({ value, className = "" }: { value: string; className?: string }) {
  const { size, path } = useMemo(() => {
    const { modules } = QRCode.create(value, { errorCorrectionLevel: "M" })
    let d = ""
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) d += `M${x + 1} ${y + 1}h1v1h-1z`
    }
    return { size: modules.size + 2, path: d }
  }, [value])
  return (
    <svg viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label="QR code" className={className}>
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}

/**
 * A link to hand to someone: as a QR code to scan in person, or sent from this
 * phone by its share sheet, a text message or an email. Nothing is sent by the
 * app itself; the creator's phone opens Messages or Mail with the link filled in.
 */
export function ShareLink({ url, subject, message, qr = true }: { url: string; subject: string; message: string; qr?: boolean }) {
  const canShare = useSyncExternalStore(noSubscribe, () => typeof navigator.share === "function", () => false)
  const [copied, setCopied] = useState(false)
  const body = `${message}\n${url}`

  return (
    <div className="space-y-3">
      {qr ? (
        <div className="mx-auto w-full max-w-[260px] rounded-sm bg-white p-2 lg:max-w-[320px]">
          <QrCode value={url} />
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        {canShare ? (
          <button className={`${linkBtn} col-span-2`} onClick={() => navigator.share({ title: subject, text: message, url }).catch(() => {})}>
            Share…
          </button>
        ) : null}
        <a className={linkBtn} href={`sms:?&body=${encodeURIComponent(body)}`}>
          Text
        </a>
        <a className={linkBtn} href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>
          Email
        </a>
        <button
          className={`${linkBtn} col-span-2`}
          onClick={() => {
            navigator.clipboard?.writeText(url).then(() => setCopied(true), () => {})
          }}
        >
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      <p className="break-all text-center font-mono text-[11px] text-text-3" data-testid="join-url">
        {url}
      </p>
    </div>
  )
}
