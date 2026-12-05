import type { APIRequestContext } from "@playwright/test"

/** The id of the phase that is open now. Orders and submits name the phase they are for. */
export async function openPhase(request: APIRequestContext, code: string): Promise<number> {
  const view = await (await request.get(`/api/games/${code}`)).json()
  return view.phase.id
}
