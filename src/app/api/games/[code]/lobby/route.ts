import { getDb } from "@/server/db"
import { updateLobby, type LobbyAction } from "@/server/games"
import { change, credentialsFor, readJson } from "@/server/http"

/** Join first: pick or hand out powers, settle the players, then start the game. */
export async function POST(req: Request, ctx: RouteContext<"/api/games/[code]/lobby">) {
  const { code } = await ctx.params
  return change(req, async () => updateLobby(getDb(), code, await credentialsFor(code), await readJson<LobbyAction>(req)))
}
