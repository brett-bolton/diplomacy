import { getDb } from "@/server/db"
import { viewGame } from "@/server/games"
import { credentialsFor, handle } from "@/server/http"

export async function GET(req: Request, ctx: RouteContext<"/api/games/[code]">) {
  const { code } = await ctx.params
  return handle(async () => viewGame(getDb(), code, await credentialsFor(code), new URL(req.url).origin))
}
