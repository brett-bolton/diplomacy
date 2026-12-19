import { getDb } from "@/server/db"
import { joinWithLink } from "@/server/games"
import { LIMITS } from "@/server/ratelimit"
import { change, credentialsFor, deviceCookie, readJson, setIdentityCookie } from "@/server/http"

/** Open a join link: a one-time player link, or the lobby's invite link (which needs a name first). */
export async function POST(req: Request, ctx: RouteContext<"/api/games/[code]/join">) {
  const { code } = await ctx.params
  return change(req, async () => {
    const { token, name } = await readJson<{ token: string; name?: string }>(req)
    const result = await joinWithLink(getDb(), code, String(token ?? ""), await credentialsFor(code), name === undefined ? undefined : String(name))
    if (result.joined && result.deviceToken) await setIdentityCookie(deviceCookie(code), result.deviceToken)
    return result.joined ? { joined: true, name: result.name } : result
  }, LIMITS.link)
}
