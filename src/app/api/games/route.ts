import { connection } from "next/server"
import { getDb } from "@/server/db"
import { createGame, listGames, type CreateGameInput } from "@/server/games"
import { LIMITS } from "@/server/ratelimit"
import { change, creatorCookie, deviceCookie, handle, readJson, setIdentityCookie } from "@/server/http"

export async function POST(req: Request) {
  return change(req, async () => {
    const input = await readJson<CreateGameInput>(req)
    const { code, creatorToken, deviceToken } = await createGame(getDb(), input)
    await setIdentityCookie(creatorCookie(code), creatorToken)
    // The creator chose a seat: this phone is that player (or game master) too.
    if (deviceToken) await setIdentityCookie(deviceCookie(code), deviceToken)
    return { code }
  }, LIMITS.create)
}

/** Every started game, for the home page. */
export async function GET() {
  await connection()
  return handle(async () => ({ games: await listGames(getDb()) }))
}
