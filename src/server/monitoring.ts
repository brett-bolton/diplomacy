// Error reporting to Sentry (server side). Reports only unexpected failures:
// a GameError is the app refusing a request, not a bug. Nothing that identifies
// a player is sent: identity lives in cookies, so those never leave.

import * as Sentry from "@sentry/nextjs"

/** Report an unexpected error. Does nothing when Sentry isn't set up (local runs, tests). */
export function reportError(error: unknown, where?: string) {
  Sentry.captureException(error, where ? { tags: { where } } : undefined)
}

const SECRET_HEADERS = ["cookie", "set-cookie", "authorization", "x-forwarded-for", "x-real-ip"]

/** The database driver's failure text ends with the query's values ("params: …"), which can hold tokens and names. */
const withoutParams = (text: string) => text.replace(/\n?\s*params:[\s\S]*$/, "\nparams: removed")

/** Strip everything from an event that could carry a token, a cookie, an address or a player's orders. */
export function scrubEvent<T extends Sentry.ErrorEvent>(event: T): T {
  delete event.user
  delete event.breadcrumbs
  if (event.message) event.message = withoutParams(event.message)
  for (const e of event.exception?.values ?? []) if (e.value) e.value = withoutParams(e.value)
  if (event.request) {
    delete event.request.cookies
    delete event.request.data
    delete event.request.query_string
    const headers = event.request.headers
    if (headers) for (const name of Object.keys(headers)) if (SECRET_HEADERS.includes(name.toLowerCase())) delete headers[name]
  }
  return event
}
