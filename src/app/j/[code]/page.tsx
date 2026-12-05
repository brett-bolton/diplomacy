"use client"

import { useParams, useRouter } from "next/navigation"
import { Suspense, useEffect, useRef, useState } from "react"
import { api, ApiError } from "@/ui/api"
import { Button, Card, ErrorText } from "@/ui/kit"

/** A manage link's fragment is this, then its token (see the manage route). */
const MANAGE_PREFIX = "manage."

/**
 * Join-link landing page. The token is in the URL fragment (never sent to the
 * server in the page request, so link previewers can't use it up). A one-time
 * player link swaps it for a device cookie and opens the game. The lobby's
 * invite link asks for a name first. A manage link gives this device the
 * game's setup instead of a seat.
 */
function JoinPage() {
  const { code } = useParams<{ code: string }>()
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  /** Set when the link is the lobby's invite link and needs a name. */
  const [gameName, setGameName] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  /** The link itself is no good (used, replaced, wrong): trying again won't help. */
  const [dead, setDead] = useState(false)
  /** A manage link: it gives this device the game's setup, not a seat. */
  const [managing, setManaging] = useState(false)
  const started = useRef(false)

  async function join(withName?: string) {
    const token = window.location.hash.slice(1)
    if (!token) {
      setDead(true)
      setError("This link is missing its join code. Scan the QR code or open the link again.")
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (token.startsWith(MANAGE_PREFIX)) {
        setManaging(true)
        await api.openManageLink(code, token.slice(MANAGE_PREFIX.length))
        history.replaceState(null, "", window.location.pathname)
        router.replace(`/g/${code}/admin`)
        return
      }
      const r = await api.join(code, token, withName)
      if (!r.joined) {
        setGameName(r.gameName)
        setBusy(false)
        return
      }
      history.replaceState(null, "", window.location.pathname)
      router.replace(`/g/${code}`)
    } catch (e) {
      setError((e as Error).message)
      setDead(e instanceof ApiError && e.status === 404)
      setBusy(false)
    }
  }

  useEffect(() => {
    if (started.current) return
    started.current = true
    join()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (gameName !== null && !dead) {
    return (
      <main className="safe-top mx-auto w-full max-w-md flex-1 px-4 py-16">
        <Card className="space-y-3 p-6">
          <div>
            <p className="text-sm text-text-2">You&apos;re invited to a game of Diplomacy</p>
            <h1 className="font-display text-[26px] font-semibold leading-tight">{gameName}</h1>
          </div>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim()) return setError("Enter your name.")
              join(name.trim())
            }}
          >
            <label className="block">
              <span className="text-sm text-text-2">Your name, as the others know you</span>
              <input
                className="min-h-11 w-full rounded-xl border border-line bg-surface px-3"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={40}
                autoFocus
                autoComplete="given-name"
              />
            </label>
            <ErrorText>{error}</ErrorText>
            <Button type="submit" variant="primary" className="w-full" disabled={busy}>
              {busy ? "Joining…" : "Join game"}
            </Button>
          </form>
        </Card>
      </main>
    )
  }

  return (
    <main className="safe-top mx-auto w-full max-w-md flex-1 px-4 py-16">
      <Card className="space-y-3 p-6">
        <h1 className="font-display text-[26px] font-semibold leading-tight">
          {error ? (managing ? "This link can't be used" : "Can't join with this link") : managing ? `Opening the setup for game ${code}…` : `Joining game ${code}…`}
        </h1>
        {error ? (
          <>
            <ErrorText>{error}</ErrorText>
            {!dead ? (
              <Button onClick={() => join()} disabled={busy}>
                Try again
              </Button>
            ) : null}
          </>
        ) : (
          <p className="text-text-2">{managing ? "Giving this device the game's setup." : "Linking this phone to your seat."}</p>
        )}
      </Card>
    </main>
  )
}

export default function Page() {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-md px-4 py-16 text-text-2">Loading…</main>}>
      <JoinPage />
    </Suspense>
  )
}
