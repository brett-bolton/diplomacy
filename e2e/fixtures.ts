import { test as base, type Browser, type BrowserContext } from "@playwright/test"

/** Opens a browser context that the test closes for you when it ends. */
export type OpenContext = (options?: Parameters<Browser["newContext"]>[0]) => Promise<BrowserContext>

/**
 * `test` with an `openContext` fixture, for tests that play several phones at once.
 *
 * The browser lives as long as the worker, so a context that a test opens with
 * `browser.newContext()` and never closes stays alive through every later test:
 * its page keeps polling the game and holds a dev-server socket. `openContext`
 * closes each context it opened when the test ends, whether it passed or failed.
 */
export const test = base.extend<{ openContext: OpenContext }>({
  openContext: async ({ browser }, provide) => {
    const opened: BrowserContext[] = []
    await provide(async (options) => {
      const ctx = await browser.newContext(options)
      opened.push(ctx)
      return ctx
    })
    await Promise.all(opened.map((ctx) => ctx.close()))
  },
})
