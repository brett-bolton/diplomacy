// Helpers for route handlers: identity cookies and error mapping.

import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { getDb } from "./db"
import { GameError, type Credentials } from "./games"
import { reportError } from "./monitoring"
import { LIMITS, callerKey, hit, type Limit } from "./ratelimit"

const ONE_YEAR = 60 * 60 * 24 * 365

export const creatorCookie = (code: string) => `dip_c_${code.toUpperCase()}`
export const deviceCookie = (code: string) => `dip_d_${code.toUpperCase()}`

export async function credentialsFor(code: string): Promise<Credentials> {
  const jar = await cookies()
  return {
    creatorToken: jar.get(creatorCookie(code))?.value,
    deviceToken: jar.get(deviceCookie(code))?.value,
  }
}

export async function setIdentityCookie(name: string, value: string) {
  const jar = await cookies()
  jar.set(name, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ONE_YEAR,
  })
}

/** The request body as a JSON object (never null, an array or a bare value). */
export async function readJson<T>(req: Request): Promise<T> {
  const text = await req.text()
  if (text.length > 64_000) throw new GameError(413, "Request too large.")
  let data: unknown
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    throw new GameError(400, "That request couldn't be read. Reload and try again.")
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new GameError(400, "That request couldn't be read. Reload and try again.")
  return data as T
}

/** A whole number from a request body, or a 400. */
export function intField(value: unknown, message: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new GameError(400, message)
  return value
}

/**
 * True unless a browser says the request came from another site. Identity is a
 * cookie, so a page on another site must not be able to act with it; this
 * backs up the cookies' SameSite=Lax. Browsers send Sec-Fetch-Site (and Origin
 * on anything but a plain GET); a client that sends neither isn't a browser
 * and carries no one's cookies.
 */
export function isSameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site")
  if (site) return site === "same-origin" || site === "none"
  const origin = req.headers.get("origin")
  if (!origin) return true
  try {
    return new URL(origin).host === new URL(req.url).host
  } catch {
    return false
  }
}

export async function handle<T>(fn: () => Promise<T>): Promise<NextResponse> {
  try {
    const data = await fn()
    return NextResponse.json(data ?? { ok: true }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    if (e instanceof GameError) return NextResponse.json({ error: e.message }, { status: e.status, headers: { "Cache-Control": "no-store" } })
    console.error(e)
    reportError(e, "route")
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500, headers: { "Cache-Control": "no-store" } })
  }
}

const NO_STORE = { "Cache-Control": "no-store" }

/**
 * `handle` for a request that changes something: refused when it comes from
 * another site, and when this caller has made too many requests of its kind.
 */
export async function change<T>(req: Request, fn: () => Promise<T>, limit: Limit = LIMITS.write): Promise<NextResponse> {
  if (!isSameOrigin(req)) return NextResponse.json({ error: "This request came from another site, so it was refused." }, { status: 403, headers: NO_STORE })
  const wait = await tooMany(req, limit)
  if (wait !== null) {
    return NextResponse.json({ error: "Too many requests in a short time. Wait a bit, then try again." }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(wait) } })
  }
  return handle(fn)
}

/**
 * Seconds to wait if this caller is over `limit`, else null. A broken counter
 * never blocks anyone, and `next dev` isn't limited: the end-to-end tests make
 * far more games from one address than a real caller would.
 */
async function tooMany(req: Request, limit: Limit): Promise<number | null> {
  if (process.env.NODE_ENV === "development") return null
  try {
    const { limited, retryAfter } = await hit(getDb(), limit, callerKey(req))
    return limited ? retryAfter : null
  } catch (e) {
    console.warn("Rate limit check failed; letting the request through.", e)
    return null
  }
}
