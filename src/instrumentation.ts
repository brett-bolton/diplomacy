import * as Sentry from "@sentry/nextjs"
import { scrubEvent } from "./server/monitoring"

// Sentry's project is connected to Production only, so there is no DSN anywhere else
// and the SDK stays off in local runs and previews.
export function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN
  Sentry.init({
    dsn,
    enabled: !!dsn && process.env.NODE_ENV === "production",
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    // Collect nothing about the request, the player or the database: errors and their stack traces only.
    // (The defaults send cookies, headers, bodies, query values and local variables, and a player's
    // identity is in a cookie.) `scrubEvent` removes the same things again before anything is sent.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    tracesSampleRate: 0,
    beforeBreadcrumb: () => null,
    beforeSend: scrubEvent,
  })
}

/** Next calls this for errors it catches itself (a page or route that throws). */
export const onRequestError = Sentry.captureRequestError
