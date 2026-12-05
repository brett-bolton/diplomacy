import { getDb } from "@/server/db"
import { GameError, cancelTimer, extendTimer, setTimer } from "@/server/games"
import { change, credentialsFor, readJson } from "@/server/http"

export async function POST(req: Request, ctx: RouteContext<"/api/games/[code]/timer">) {
  const { code } = await ctx.params
  return change(req, async () => {
    const body = await readJson<{ action: "set" | "extend" | "cancel"; minutes?: number }>(req)
    const creds = await credentialsFor(code)
    if (body.action === "set") return setTimer(getDb(), code, creds, Number(body.minutes))
    if (body.action === "extend") return extendTimer(getDb(), code, creds)
    if (body.action === "cancel") return cancelTimer(getDb(), code, creds)
    throw new GameError(400, "Unknown timer action.")
  })
}
