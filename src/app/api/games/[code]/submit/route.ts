import { getDb } from "@/server/db"
import { submitOrders } from "@/server/games"
import { change, credentialsFor, intField, readJson } from "@/server/http"

export async function POST(req: Request, ctx: RouteContext<"/api/games/[code]/submit">) {
  const { code } = await ctx.params
  return change(req, async () => {
    const { phaseId, requestId } = await readJson<{ phaseId: unknown; requestId: unknown }>(req)
    // The phase the player reviewed: a late or repeated submit can't lock in the next one.
    const phase = intField(phaseId, "This page is out of date. Reload it and try again.")
    return submitOrders(getDb(), code, await credentialsFor(code), typeof requestId === "string" ? requestId.slice(0, 100) : "", phase)
  })
}
