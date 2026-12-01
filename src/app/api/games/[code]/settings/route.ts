import { getDb } from "@/server/db"
import { setPhysicalBoard } from "@/server/games"
import { credentialsFor, handle, readJson } from "@/server/http"

export async function POST(req: Request, ctx: RouteContext<"/api/games/[code]/settings">) {
  const { code } = await ctx.params
  return handle(async () => {
    const body = await readJson<{ physicalBoard?: boolean }>(req)
    await setPhysicalBoard(getDb(), code, await credentialsFor(code), body.physicalBoard as boolean)
  })
}
