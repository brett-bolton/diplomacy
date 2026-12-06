import { describe, expect, it } from "vitest"
import { limitLabel, outcome, outcomeBrief } from "./result"

const people = [
  { seat: 0, name: "Anna" },
  { seat: 1, name: "Ben" },
  { seat: 2, name: "Cleo" },
  { seat: null, name: "Gm" },
]

describe("limitLabel", () => {
  it("says a time limit in hours and minutes", () => {
    expect(limitLabel(1)).toBe("1 minute")
    expect(limitLabel(45)).toBe("45 minutes")
    expect(limitLabel(60)).toBe("1 hour")
    expect(limitLabel(90)).toBe("1 hour 30 minutes")
    expect(limitLabel(180)).toBe("3 hours")
    expect(limitLabel(1440)).toBe("24 hours")
  })
})

describe("outcome", () => {
  it("keeps the wording of a win and a draw", () => {
    expect(outcome({ kind: "draw" }, people)).toEqual({ title: "The game ended in a draw", detail: null })
    expect(outcome({ kind: "victory", seat: 2, powers: ["FRA"] }, people)).toEqual({ title: "Cleo wins", detail: "France" })
    expect(outcome({ kind: "victory", seat: 5, powers: ["RUS"] }, people).title).toBe("A player wins")
  })

  it("names the one winner on the time limit, with their count", () => {
    expect(outcome({ kind: "timeLimit", year: 1903, scope: "power", centers: 9, winners: [{ seat: 2, powers: ["FRA"] }] }, people)).toEqual({
      title: "Time's up: Cleo wins",
      detail: "France held the most supply centers when the time limit ran out: 9.",
    })
  })

  it("names everyone who shares a tied win", () => {
    expect(
      outcome(
        {
          kind: "timeLimit",
          year: 1903,
          scope: "power",
          centers: 7,
          winners: [
            { seat: 0, powers: ["AUS"] },
            { seat: 2, powers: ["FRA"] },
          ],
        },
        people,
      ),
    ).toEqual({ title: "Time's up: Anna and Cleo share the win", detail: "Austria and France each held 7 supply centers, the most when the time limit ran out." })
    const three = outcome(
      {
        kind: "timeLimit",
          year: 1903,
        scope: "power",
        centers: 1,
        winners: [
          { seat: 0, powers: ["AUS"] },
          { seat: 1, powers: ["ENG"] },
          { seat: 2, powers: ["FRA"] },
        ],
      },
      people,
    )
    expect(three.title).toBe("Time's up: Anna, Ben and Cleo share the win")
    expect(three.detail).toBe("Austria, England and France each held 1 supply center, the most when the time limit ran out.")
  })

  it("is one winner when two of a player's own powers tie", () => {
    expect(outcome({ kind: "timeLimit", year: 1903, scope: "power", centers: 6, winners: [{ seat: 1, powers: ["AUS", "FRA"] }] }, people)).toEqual({
      title: "Time's up: Ben wins",
      detail: "Austria and France each held 6 supply centers, the most when the time limit ran out.",
    })
  })

  it("counts a player's powers together in the 2-player game", () => {
    expect(outcome({ kind: "timeLimit", year: 1903, scope: "player", centers: 13, winners: [{ seat: 0, powers: ["ENG", "FRA", "RUS"] }] }, people)).toEqual({
      title: "Time's up: Anna wins",
      detail: "England, France and Russia together held the most supply centers when the time limit ran out: 13.",
    })
    expect(
      outcome(
        {
          kind: "timeLimit",
          year: 1903,
          scope: "player",
          centers: 11,
          winners: [
            { seat: 0, powers: ["ENG", "FRA", "RUS"] },
            { seat: 1, powers: ["AUS", "GER", "TUR"] },
          ],
        },
        people,
      ),
    ).toEqual({ title: "Time's up: Anna and Ben share the win", detail: "Each player held 11 supply centers when the time limit ran out." })
  })
})

describe("outcomeBrief", () => {
  it("is one short line for the games list", () => {
    expect(outcomeBrief(null)).toBe("Over")
    expect(outcomeBrief({ kind: "draw" })).toBe("Draw")
    expect(outcomeBrief({ kind: "victory", seat: 0, powers: ["ENG", "FRA", "RUS"] })).toBe("England + France + Russia won")
    expect(outcomeBrief({ kind: "timeLimit", year: 1903, scope: "power", centers: 9, winners: [{ seat: 2, powers: ["FRA"] }] })).toBe("France won at the time limit")
    expect(
      outcomeBrief({
        kind: "timeLimit",
          year: 1903,
        scope: "power",
        centers: 7,
        winners: [
          { seat: 0, powers: ["AUS"] },
          { seat: 2, powers: ["FRA"] },
        ],
      }),
    ).toBe("Shared win at the time limit")
  })
})
