"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import { Suspense, useState } from "react"
import { api } from "@/ui/api"
import { BoardSetting, ListingSetting } from "@/ui/BoardSetting"
import { GameLimitCard } from "@/ui/GameLimit"
import { useGame } from "@/ui/hooks"
import { Button, Card, ErrorText, HomeLink, MessageScreen, Pill, Sheet, buttonClass, linkCls } from "@/ui/kit"
import { Columns } from "@/ui/layout"
import { Lobby } from "@/ui/Lobby"
import { ManageLink } from "@/ui/ManageLink"
import { ShareLink } from "@/ui/ShareLink"
import { powerName } from "@/ui/text"

function AdminPage() {
  const { code } = useParams<{ code: string }>()
  const { view, error, refresh, serverNow } = useGame(code, 4000)
  /** The invite sheet: one fresh one-time link, as a QR code or sent from this phone. */
  const [qr, setQr] = useState<{ name: string; url: string; replaced: boolean } | null>(null)
  const [confirmReset, setConfirmReset] = useState<{ id: string; name: string } | null>(null)
  const [confirmDraw, setConfirmDraw] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  async function showQr(id: string, name: string, reset: boolean, replaced = false) {
    setActionError(null)
    try {
      const { url } = await api.joinLink(code, id, reset)
      setQr({ name, url, replaced })
      refresh()
    } catch (e) {
      setActionError((e as Error).message)
    }
  }

  if (!view) return <MessageScreen home={!!error}>{error?.message}</MessageScreen>
  if (!view.me.manager) {
    return (
      <main className="safe-top mx-auto max-w-md space-y-3 px-4 py-8">
        <HomeLink />
        <Card className="space-y-2 p-5 text-text-2">
          <p>Only the game&apos;s creator and its game master can see this page.</p>
          <p className="text-sm">
            Set this game up on another device? Open this page there and make a link under &ldquo;Manage from another device&rdquo;, or ask the game master to make one for you.
          </p>
          <Link href={`/g/${code}`} className={linkCls}>
            Open the game ›
          </Link>
        </Card>
      </main>
    )
  }
  if (view.kind === "lobby") {
    return (
      <main className="safe-top safe-bottom mx-auto w-full max-w-md flex-1 px-4 py-8 lg:max-w-5xl lg:px-6 lg:py-12">
        <Lobby view={view} code={code} refresh={refresh} />
      </main>
    )
  }

  const tvUrl = typeof window !== "undefined" ? `${window.location.origin}/g/${view.game.code}/tv` : ""
  const joined = view.participants.filter((p) => p.joined).length

  return (
    <main className="safe-top safe-bottom mx-auto w-full max-w-md flex-1 space-y-4 px-4 py-8 lg:max-w-5xl lg:px-6 lg:py-12">
      <div>
        <HomeLink className="-mt-4" />
        <p className="text-sm text-text-2">Game code {view.game.code}</p>
        <h1 className="font-display text-3xl font-semibold leading-tight">{view.game.name}</h1>
      </div>

      <Columns
        left={
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Players</h2>
              <span className="text-sm text-text-2">
                {joined} of {view.participants.length} joined
              </span>
            </div>
            <p className="mt-1 text-sm text-text-2">
              Invite each person with their own link: show them the QR code, or send it by text or email. Opening it links their phone to their seat. Each link works once.
            </p>
            <ul className="mt-3 divide-y divide-line">
              {view.participants.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {p.name}
                      {p.id === view.me.participantId ? <span className="font-normal text-text-3"> · you</span> : null}
                    </p>
                    <p className="text-sm text-text-2">
                      {p.powers.length ? p.powers.map(powerName).join(" + ") : ""}
                      {p.isGameMaster ? (p.powers.length ? " · game master" : "Game master") : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {p.joined ? <Pill tone="success">Joined</Pill> : p.invited ? <Pill>Link made</Pill> : null}
                    {p.joined ? (
                      <Button variant="ghost" className="px-2 text-sm" onClick={() => setConfirmReset({ id: p.id, name: p.name })} aria-label={`Reset phone for ${p.name}`}>
                        Reset phone
                      </Button>
                    ) : (
                      <Button className="px-3 text-sm" onClick={() => showQr(p.id, p.name, false, p.invited)} aria-label={p.invited ? `New link for ${p.name}` : `Invite ${p.name}`}>
                        {p.invited ? "New link" : "Invite"}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <ErrorText>{actionError}</ErrorText>
          </Card>
        }
        right={
          <>
            <Card className="space-y-2 p-4">
              <h2 className="font-display text-lg font-semibold">Table view</h2>
              <p className="text-sm text-text-2">The game on a TV everyone can see: the map with every province named, the timer, who&apos;s still ordering, supply centers, and each turn&apos;s orders revealed on the map as soon as it&apos;s adjudicated. It keeps the screen awake; use Fullscreen for the best view.</p>
              <p className="break-all font-mono text-xs text-text-3">{tvUrl}</p>
              <div className="flex gap-2">
                <Link href={`/g/${view.game.code}/tv`} target="_blank" className={buttonClass("secondary", "flex-1 px-2 text-center")}>
                  Open table view
                </Link>
                <Link href={`/g/${view.game.code}`} className={buttonClass("secondary", "flex-1 px-2 text-center")}>
                  Open game
                </Link>
              </div>
            </Card>

            <GameLimitCard view={view} serverNow={serverNow} />
            <BoardSetting view={view} code={code} onChanged={refresh} />
            <ListingSetting isPrivate={view.game.isPrivate} code={code} onChanged={refresh} />
            <ManageLink code={code} gameName={view.game.name} linkOut={view.game.manageLinkOut} onChanged={refresh} />

            {view.game.status === "active" ? (
              <Card className="space-y-2 p-4">
                <h2 className="font-display text-lg font-semibold">End the game</h2>
                <p className="text-sm text-text-2">If the players agree to a draw, record it here. Everyone still on the board shares it.</p>
                <Button variant="ghost" className="text-danger" onClick={() => setConfirmDraw(true)}>
                  Record a draw
                </Button>
              </Card>
            ) : null}
          </>
        }
      />

      <Sheet open={!!qr} onClose={() => setQr(null)} title={qr ? `Invite ${qr.name}` : ""}>
        {qr ? (
          <div className="space-y-3">
            {qr.replaced ? <p className="text-sm text-warning">This is a new link. The one you sent {qr.name} before no longer works.</p> : null}
            <p className="text-center text-sm text-text-2">Only {qr.name} should use this link. It works once.</p>
            <ShareLink url={qr.url} subject={`Your link for ${view.game.name}`} message={`${qr.name}, here's your link for our Diplomacy game, ${view.game.name}. It's just for you and works once:`} />
          </div>
        ) : null}
      </Sheet>

      <Sheet open={!!confirmReset} onClose={() => setConfirmReset(null)} title="Reset this phone?">
        <p className="text-sm text-text-2">
          {confirmReset?.name}&apos;s current phone will be signed out. You&apos;ll get a new link for them, to show as a QR code or send. Their saved orders stay.
        </p>
        <div className="mt-4 grid gap-2">
          <Button
            variant="danger"
            onClick={async () => {
              const r = confirmReset!
              setConfirmReset(null)
              await showQr(r.id, r.name, true)
            }}
          >
            Reset and get a new link
          </Button>
          <Button variant="ghost" onClick={() => setConfirmReset(null)}>
            Cancel
          </Button>
        </div>
      </Sheet>

      <Sheet open={confirmDraw} onClose={() => setConfirmDraw(false)} title="Record a draw?">
        <p className="text-sm text-text-2">This ends the game for everyone. It can&apos;t be undone.</p>
        <div className="mt-4 grid gap-2">
          <Button
            variant="danger"
            onClick={async () => {
              setConfirmDraw(false)
              try {
                await api.draw(code)
                refresh()
              } catch (e) {
                setActionError((e as Error).message)
              }
            }}
          >
            End the game as a draw
          </Button>
          <Button variant="ghost" onClick={() => setConfirmDraw(false)}>
            Cancel
          </Button>
        </div>
      </Sheet>
    </main>
  )
}

export default function Page() {
  return (
    <Suspense fallback={<MessageScreen />}>
      <AdminPage />
    </Suspense>
  )
}
