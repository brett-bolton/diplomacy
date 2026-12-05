"use client"

import { useState } from "react"
import { api } from "./api"
import { Button, Card, ErrorText, Sheet } from "./kit"
import { ShareLink } from "./ShareLink"

/**
 * Creator / game master: a one-time link that opens the game's setup on another
 * device. It is the way back in if this device is lost or its cookies are
 * cleared, and the way to bring in a co-host.
 */
export function ManageLink({ code, gameName, linkOut, onChanged, className = "" }: { code: string; gameName: string; linkOut: boolean; onChanged: () => void; className?: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function make() {
    setBusy(true)
    setError(null)
    try {
      setUrl((await api.manageLink(code)).url)
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className={`space-y-2 p-4 ${className}`}>
      <h2 className="font-display text-lg font-semibold">Manage from another device</h2>
      <p className="text-sm text-text-2">
        The setup opens on the device that created the game and on the game master&apos;s phone. A link opens it on one more phone or computer: keep one somewhere safe in case you lose this device, or
        send one to a co-host. Each link works once.
      </p>
      {linkOut ? <p className="text-sm text-warning">A link is out and hasn&apos;t been opened yet. Making a new one replaces it.</p> : null}
      <Button disabled={busy} onClick={make}>
        Make a link
      </Button>
      <ErrorText>{error}</ErrorText>

      <Sheet open={!!url} onClose={() => setUrl(null)} title="Manage from another device">
        {url ? (
          <div className="space-y-3">
            <p className="text-sm text-warning">Whoever opens this link can run this game&apos;s setup: hand out links, reset phones and end the game. Only give it to someone you trust.</p>
            <p className="text-center text-sm text-text-2">It works once. Open it on the other device, or keep it for later.</p>
            <ShareLink url={url} subject={`Setup link for ${gameName}`} message={`This link opens the setup for our Diplomacy game, ${gameName}. It works once:`} />
          </div>
        ) : null}
      </Sheet>
    </Card>
  )
}
