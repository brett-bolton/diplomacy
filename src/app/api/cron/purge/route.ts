import { timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"
import { getDb } from "@/server/db"
import { reportError } from "@/server/monitoring"
import { purgeStale } from "@/server/purge"

/** True when the request carries the schedule's secret. With no secret set, nothing gets in. */
function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16) return false
  const sent = Buffer.from(req.headers.get("authorization") ?? "")
  const expected = Buffer.from(`Bearer ${secret}`)
  return sent.length === expected.length && timingSafeEqual(sent, expected)
}

/** Run daily by a Vercel schedule (see vercel.json): delete games nobody is using. */
export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401, headers: { "Cache-Control": "no-store" } })
  try {
    const result = await purgeStale(getDb())
    console.info("Purged stale games.", result)
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error(e)
    reportError(e, "purge")
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500, headers: { "Cache-Control": "no-store" } })
  }
}
