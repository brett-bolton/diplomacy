import type { Metadata, Viewport } from "next"
import { Geist, Geist_Mono } from "next/font/google"
import "./globals.css"

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] })
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] })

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
    { media: "(prefers-color-scheme: light)", color: "#f6f4ef" },
    { media: "(prefers-color-scheme: dark)", color: "#15161a" },
  ],
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-dvh flex flex-col">
        {children}
        {/* The map artwork is CC BY-SA 3.0 and must be credited (see LICENSE-map.md). */}
        <footer className="flex min-h-7 shrink-0 items-center justify-center px-4 pb-[env(safe-area-inset-bottom)] text-center text-[11px] text-text-3">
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
