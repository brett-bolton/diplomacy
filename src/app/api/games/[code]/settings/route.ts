import { getDb } from "@/server/db"
import { setPhysicalBoard } from "@/server/games"
import { change, credentialsFor, readJson } from "@/server/http"

export async function POST(req: Request, ctx: RouteContext<"/api/games/[code]/settings">) {
  const { code } = await ctx.params
  return change(req, async () => {
    const body = await readJson<{ physicalBoard?: boolean }>(req)
    await setPhysicalBoard(getDb(), code, await credentialsFor(code), body.physicalBoard as boolean)
  })
}
