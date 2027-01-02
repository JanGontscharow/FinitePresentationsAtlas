# Agent Execution Guidelines

This repository deals with combinatorial enumeration, presentation standardization, and group-presentation algorithms whose runtime and memory can grow exponentially with input size. All agents working in this workspace must follow these rules.

## 1. Scale Incrementally

- **Start small and measure first.** Before running any enumeration, precomputation, benchmark, invariant sweep, Knuth-Bendix search, or ad-hoc `tsx`/`node`/`julia` script on larger parameters (`maxgen`, total relator length, partition size, word length, etc.), run it on a small baseline first (e.g., total length ≤ 5–6 or a small sample).
- **Estimate growth before stepping up.** Measure elapsed time, memory usage, and state/item counts across consecutive small sizes to calculate the empirical growth factor before moving to the next size. Never jump directly to large or unbounded parameter sizes.
- **Set explicit hard budgets.** Every ad-hoc script, sweep, benchmark, or search must include a wall-clock timeout and/or hard cap on iterations, states, or items so it terminates cleanly instead of hanging indefinitely.
- **Confirm before long runs.** If extrapolated runtime for the next parameter size exceeds ~30 seconds (or shows exponential blowup), stop, report the measured timings and estimated cost to the user, and wait for confirmation before running it.

## 2. Mandatory Progress Output

- **Never run silent compute loops.** Any script, benchmark, precomputation, enumeration, or ad-hoc command that could take more than a few seconds **must** print periodic progress output (at least every 2 seconds or every N items/states/buckets).
- **Include concrete diagnostics in every progress update:**
  - Current stage, partition, or parameter value
  - Items/states processed (and total or throughput rate, when known)
  - Elapsed wall-clock time
  - Memory usage (e.g., heap MB) for memory-intensive computations
- **Flush output early.** Do not buffer all output until completion; progress must be visible while the task is running so stalled or exponentially exploding runs can be spotted and aborted immediately.

## 3. Windows Shell & Background Task Safety

- **Never pass multiline `-e "..."` code to `.cmd` shims on Windows** (e.g., `tsx.cmd -e "..."` or `npx tsx -e "..."`). Windows batch shims truncate arguments at the first newline, which can drop `tsx`/`node` into an interactive REPL that hangs indefinitely at 0% CPU. Write a temporary `.ts` script file and execute it (or run `node` directly) instead, then clean up temporary scripts when done.
- **Always set a notification timeout on long commands.** When invoking commands that may run in the background, set `NotificationTimeoutSeconds` so a stalled or hung process surfaces promptly instead of waiting indefinitely.

## 4. Math Organization & Readable Data

- **Keep `src/math/` organized by domain.** Place mathematical modules in their domain subfolder (`representation/`, `enumeration/`, `isomorphism/`, `invariants/`, or `graph/`, with `engine.ts` as the root facade) and update `src/math/README.md` when modules are added, moved, or repurposed.
- **Keep `public/data/connections.json` multi-line and verified.** Never write minified single-line JSON to `public/data/connections.json`; always serialize via `formatConnectionsJson` in `src/storage/staticJsonStore.ts` and confirm all edges pass deterministic verification with zero invariant conflicts via Vitest.

## 5. UI Restraint & Scope Discipline

- **Build only what was requested.** Never add unrequested UI chrome — no supplementary badges, status pills, counter tags, telemetry readouts, helper callouts, subtitles, or decorative cards unless the user explicitly asks for them.
- **Suggest instead of injecting.** If an extra indicator or UI element seems helpful, leave it out of the implementation and mention it briefly as an optional idea in your reply.
- **On-demand knowledge (LMFDB "knowl" principle).** Keep pages uncluttered by default — do not dump explanations, definitions, or secondary details up front. Reveal extra knowledge dynamically on user request (e.g., clickable terms that expand inline explanations or collapsible disclosure sections).
- **Follow the academic reference aesthetic.** Keep pages calm, typographic, and sparse in color (LMFDB / Wikipedia style). Reserve `.badge` strictly for core mathematical truth values and error/conflict states; render supplementary metadata as quiet plain text or omit it. For any task touching `src/pages/`, `src/components/`, or `src/styles.css`, read `.agents/skills/ui-style-guide/SKILL.md`.

## 6. Prototype-First UI Exploration

- **Always prefer a clickable prototype so the user can test directly and give feedback.**
- **Purely visual / look-and-feel choices -> inline chat prototype (`generative_ui`).** When exploring styling, visual encodings, or how something should look (e.g., bubble chart appearance or layout aesthetics), render a self-contained interactive HTML prototype inline in the chat first (via `generative_ui` / `<agent-embed>`) without editing `src/` until the visual direction is confirmed.
- **Interactive features & workflows -> quick live prototype in the app.** When exploring new interactive workflows, pages, or behaviors that benefit from real app state and atlas data, build a quick, minimal clickable prototype directly in the live app (e.g., a minimal working slice, toggle, or isolated route) so the user can try it in the browser before polishing or refactoring.



