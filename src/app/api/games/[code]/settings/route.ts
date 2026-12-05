import { getDb } from "@/server/db"
import { GameError, setPhysicalBoard, setPrivate } from "@/server/games"
import { change, credentialsFor, readJson } from "@/server/http"

/** Creator or game master: board features on or off, and whether the game is on the home page's list. */
export async function POST(req: Request, ctx: RouteContext<"/api/games/[code]/settings">) {
  const { code } = await ctx.params
  return change(req, async () => {
    const body = await readJson<{ physicalBoard?: boolean; private?: boolean }>(req)
    const creds = await credentialsFor(code)
    if (!("physicalBoard" in body) && !("private" in body)) throw new GameError(400, "Nothing to change.")
    if ("physicalBoard" in body) await setPhysicalBoard(getDb(), code, creds, body.physicalBoard as boolean)
    if ("private" in body) await setPrivate(getDb(), code, creds, body.private as boolean)
  })
}
