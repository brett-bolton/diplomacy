import type { MetadataRoute } from "next"

// The home page can be found; a game's pages and the API can't. A game's code is
// its only key to watch it, so search engines have no business listing them.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/g/", "/j/"] } }
}
