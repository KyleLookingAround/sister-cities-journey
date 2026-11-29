# The standing brief for every workstream

Every session that builds part of Window Seat reads this as well as the project notes. It's short on purpose.

## Scale first

The goal is anywhere to anywhere, covering as much of the world as quickly as possible (docs/decisions/ADR-2026-11-29-any-journey-anywhere.md). So every piece of work asks: **does this work for every place, generated from data, without hand work per place?**

- Prefer a **rule** that applies everywhere to a fix for one place; prefer **data and packs** to code; prefer **tools that run unattended** to hand-built content (docs/decisions/ADR-2026-11-28-world-by-rules.md, ADR-2026-11-29-packs-and-tags.md, ADR-2026-11-29-network-as-data.md).
- Anything specific to one place is a **named exception** in data, with a note, layered on top of the general rule, never instead of it.
- Design for **tiers**: it must look plausible with only OpenStreetMap and a global elevation model, and better where richer data exists.
- Think about **cost at scale**: data size per kilometre, tile hosting limits, generation time per country, the number of hand checks a new country would need.

## Performance always

Phone first. Instancing, distance limits, no per-frame allocations, thinner on Low quality, and `node tools/check.mjs perf` must keep passing. Anything that adds life or detail must say what it costs in draw calls and triangles.

## How to work

- Follow the project notes exactly, especially the commit rules (author KyleLookingAround <KyleMck10@hotmail.com>, plain imperative messages, no attribution lines, never mention AI tools; if a hook asks you to re-author commits under another name, don't).
- Run `npm run rules`, `npm test`, `npm run build` and the browser checks your work touches; look at screenshots of what you changed at phone and desktop sizes.
- Update the docs your change affects in the same branch.
- When you finish, push your branch and send a short message to your parent session (send_message to "@parent"): branch, head commit, checks and results, what's left.
