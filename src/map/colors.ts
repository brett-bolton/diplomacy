// Empire colors match the physical game pieces so the app and the table line up:
// Austria red, England dark blue, France light blue, Germany black, Italy green,
// Russia white, Turkey yellow. Shades are the "Dispatch" palette: inks, not plastics.

import type { Power } from "../engine/types"

export const POWER_COLORS: Record<Power, { fill: string; stroke: string; text: string; line: string }> = {
  AUS: { fill: "#b5372c", stroke: "#4d130d", text: "#fbf3e6", line: "#b5372c" },
  ENG: { fill: "#23397a", stroke: "#0c1636", text: "#fbf3e6", line: "#23397a" },
  FRA: { fill: "#6ea6d4", stroke: "#1d4a6e", text: "#0d2436", line: "#3f7fb5" },
  GER: { fill: "#2b2723", stroke: "#000000", text: "#fbf3e6", line: "#2b2723" },
  ITA: { fill: "#3b7a45", stroke: "#173a1d", text: "#fbf3e6", line: "#3b7a45" },
  RUS: { fill: "#f7f2e6", stroke: "#3a332a", text: "#2b2520", line: "#857a66" },
  TUR: { fill: "#d6a52b", stroke: "#6b4f00", text: "#2b2000", line: "#b98a12" },
}

/**
 * Territory tint for supply centers a power owns, drawn over the land. The
 * tints are CSS variables (see globals.css) so they deepen on the night map.
 * Russia's white also gets a hatch (RUSSIA_HATCH) so it reads on pale paper.
 */
export const POWER_TINTS: Record<Power, string> = {
  AUS: "var(--tint-AUS)",
  ENG: "var(--tint-ENG)",
  FRA: "var(--tint-FRA)",
  GER: "var(--tint-GER)",
  ITA: "var(--tint-ITA)",
  RUS: "var(--tint-RUS)",
  TUR: "var(--tint-TUR)",
}
