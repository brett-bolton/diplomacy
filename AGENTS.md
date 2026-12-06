<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Look, components and wording

Before changing anything a player sees or reads, read `docs/brand.md`: color and type tokens, which `src/ui/kit.tsx` component to use, the 44px tap-target and accessibility rules, the map and power colors, and the wording rules (terms, capitals, punctuation, errors). Run its "Checks before you ship" greps on the files you touched. Section 10 lists where existing code does not follow the rules yet: follow the rule, not the old code.
