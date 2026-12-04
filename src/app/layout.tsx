import type { Metadata, Viewport } from "next"
import { Courier_Prime, Fraunces, Newsreader } from "next/font/google"
import "./globals.css"

// "Dispatch": Fraunces for titles and numbers, Newsreader for reading, Courier Prime for order notation.
const display = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], axes: ["opsz"] })
const body = Newsreader({ variable: "--font-newsreader", subsets: ["latin"], style: ["normal", "italic"], axes: ["opsz"] })
const mono = Courier_Prime({ variable: "--font-courier", subsets: ["latin"], weight: ["400", "700"] })

export const metadata: Metadata = {
  title: "Diplomacy companion",
  description: "Submit orders from your phone, adjudicate them by the rules, and step through every turn of your board game.",
  appleWebApp: { capable: true, title: "Diplomacy", statusBarStyle: "default" },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3eee2" },
    { media: "(prefers-color-scheme: dark)", color: "#16130f" },
  ],
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-dvh flex flex-col">
        {children}
        {/* The map artwork is CC BY-SA 3.0 and must be credited (see LICENSE-map.md). Shown only on pages that draw the map: see .map-credit in globals.css. */}
        <footer className="map-credit flex min-h-7 shrink-0 items-center justify-center px-4 pb-[env(safe-area-inset-bottom)] text-center text-[12px] italic text-text-3">
          <p>
            Map:{" "}
            <a href="https://commons.wikimedia.org/wiki/File:Diplomacy.svg" target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
              Martin Asal
            </a>
            ,{" "}
            <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
              CC BY-SA 3.0
            </a>{" "}
            (Wikimedia Commons), adapted
          </p>
        </footer>
      </body>
    </html>
  )
}
