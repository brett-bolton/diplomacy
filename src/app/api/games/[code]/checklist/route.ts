import { getDb } from "@/server/db"
import { tickChecklist } from "@/server/games"
import { change, credentialsFor, readJson } from "@/server/http"

export async function POST(req: Request, ctx: RouteContext<"/api/games/[code]/checklist">) {
  const { code } = await ctx.params
  return change(req, async () => {
    const body = await readJson<{ phaseId: number; index?: number; done?: boolean; synced?: boolean }>(req)
    const tick = body.synced ? ({ synced: true } as const) : { index: Number(body.index), done: !!body.done }
    await tickChecklist(getDb(), code, await credentialsFor(code), Number(body.phaseId), tick)
  })
}
