import { getDb } from "@/server/db"
import { createGame, type CreateGameInput } from "@/server/games"
import { creatorCookie, deviceCookie, handle, readJson, setIdentityCookie } from "@/server/http"

export async function POST(req: Request) {
  return handle(async () => {
    const input = await readJson<CreateGameInput>(req)
    const { code, creatorToken, deviceToken } = await createGame(getDb(), input)
    await setIdentityCookie(creatorCookie(code), creatorToken)
    // The creator chose a seat: this phone is that player (or game master) too.
    if (deviceToken) await setIdentityCookie(deviceCookie(code), deviceToken)
    return { code }
  })
}
