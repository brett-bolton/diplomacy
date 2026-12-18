import { getDb } from "@/server/db"
import { issueManageToken, redeemManageToken } from "@/server/games"
import { LIMITS } from "@/server/ratelimit"
import { change, creatorCookie, credentialsFor, readJson, setIdentityCookie } from "@/server/http"

/** Creator or game master: a fresh one-time manage link. Like a join link, the token goes in the URL fragment. */
export async function POST(req: Request, ctx: RouteContext<"/api/games/[code]/manage">) {
  const { code } = await ctx.params
  return change(req, async () => {
    const token = await issueManageToken(getDb(), code, await credentialsFor(code))
    const origin = new URL(req.url).origin
    return { url: `${origin}/j/${code.toUpperCase()}#manage.${token}` }
  })
}

/** Open a manage link: this device gets creator control. */
export async function PUT(req: Request, ctx: RouteContext<"/api/games/[code]/manage">) {
  const { code } = await ctx.params
  return change(req, async () => {
    const { token } = await readJson<{ token?: string }>(req)
    const { creatorToken } = await redeemManageToken(getDb(), code, String(token ?? ""))
    await setIdentityCookie(creatorCookie(code), creatorToken)
  }, LIMITS.link)
}
