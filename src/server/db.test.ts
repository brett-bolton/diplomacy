import { describe, expect, it } from "vitest"
import { withVerifiedTls } from "./db"

describe("database URL", () => {
  it("asks for a verified connection wherever the URL asks for a weaker or ambiguous one", () => {
    for (const mode of ["prefer", "require", "verify-ca"]) {
      expect(withVerifiedTls(`postgresql://u:p@host/db?sslmode=${mode}`)).toBe("postgresql://u:p@host/db?sslmode=verify-full")
      expect(withVerifiedTls(`postgresql://u:p@host/db?sslmode=${mode}&channel_binding=require`)).toBe("postgresql://u:p@host/db?sslmode=verify-full&channel_binding=require")
      expect(withVerifiedTls(`postgresql://u:p@host/db?connect_timeout=5&sslmode=${mode}`)).toBe("postgresql://u:p@host/db?connect_timeout=5&sslmode=verify-full")
    }
  })

  it("leaves every other URL alone", () => {
    for (const url of ["postgresql://u:p@host/db?sslmode=verify-full", "postgresql://u:p@host/db?sslmode=disable", "postgresql://u:p@localhost/db", "postgresql://u:p@host/db?x=sslmode=require"]) {
      expect(withVerifiedTls(url)).toBe(url)
    }
  })
})
