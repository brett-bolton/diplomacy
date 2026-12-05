import { getDb } from "@/server/db"
import { saveDraft } from "@/server/games"
import { change, credentialsFor, intField, readJson } from "@/server/http"
import type { Power } from "@/engine/types"

export async function PUT(req: Request, ctx: RouteContext<"/api/games/[code]/orders">) {
  const { code } = await ctx.params
  return change(req, async () => {
    const { phaseId, power, orders } = await readJson<{ phaseId: unknown; power: Power; orders: unknown }>(req)
    // The phase the orders were written for: a stale page can't change the phase that is open now.
    await saveDraft(getDb(), code, await credentialsFor(code), power, orders, intField(phaseId, STALE_PAGE))
  })
}

const STALE_PAGE = "This page is out of date. Reload it and try again."
