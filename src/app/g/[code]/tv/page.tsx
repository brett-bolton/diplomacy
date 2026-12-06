"use client"

import { useParams } from "next/navigation"
import { Suspense } from "react"
import { useGame } from "@/ui/hooks"
import { MessageScreen } from "@/ui/kit"
import { TableView, TvLobby } from "@/ui/TableView"

/** Table view for a TV everyone can see: the map, timer, who's still ordering, centers, and each turn's reveal. */
function TvPage() {
  const { code } = useParams<{ code: string }>()
  const { view, error, refresh, serverNow } = useGame(code)
  if (!view) return <MessageScreen>{error?.message}</MessageScreen>
  if (view.kind === "lobby") return <TvLobby view={view} />
  return <TableView code={code} view={view} serverNow={serverNow} refresh={refresh} />
}

export default function Page() {
  return (
    <Suspense fallback={<MessageScreen />}>
      <TvPage />
    </Suspense>
  )
}
