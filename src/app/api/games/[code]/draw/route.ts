import { getDb } from "@/server/db"
import { recordDraw } from "@/server/games"
import { change, credentialsFor } from "@/server/http"

export async function POST(req: Request, ctx: RouteContext<"/api/games/[code]/draw">) {
  const { code } = await ctx.params
  return change(req, async () => recordDraw(getDb(), code, await credentialsFor(code)))
}
