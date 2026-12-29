---
name: ui-style-guide
description: >-
  Use whenever adding, modifying, or reviewing UI components, pages, layouts,
  or styles under src/pages/, src/components/, or src/styles.css. Enforces the
  project's calm academic-reference aesthetic (LMFDB / Wikipedia style), strict
  badge restraint, and minimal-diff scope discipline so the agent never injects
  unrequested visual clutter.
---

# UI Style Guide & Restraint Policy

This project is a **mathematical reference atlas** (closer in spirit to LMFDB
or Wikipedia than a SaaS dashboard). Visual clarity comes from typography,
tables, whitespace, and mathematical notation — not from colored pills,
telemetry tags, or decorative chrome.

## 1. Strict Scope Discipline ("Don't Assume")

- **Implement only what the user asked for.** Do not invent extra counters,
  status chips, latency indicators, provenance pills, explanatory banners, or
  subtitles to "make the page feel richer."
- **Propose, never inject.** If you think an extra badge, helper note, or
  control might be useful, finish the requested change cleanly without it and
  offer it as a one-line optional suggestion in your final response.
- **Minimal diff on existing UI.** Do not restyle untouched sections, headers,
  or sibling components unless explicitly requested.

## 2. Badge & Pill Policy

Pill badges (`.badge`, `.badge-info`, `.badge-true`, `.badge-false`,
`.badge-warn`) carry high visual weight and easily distract from the math.

### Allowed uses of `.badge`
- **Core mathematical truth / invariant verdicts** (e.g., `ProvenTrue`,
  `ProvenFalse`, `Unknown` in invariant results) when high-scan distinction is
  genuinely needed.
- **Error, warning, or conflict states** (e.g., invariant conflicts,
  verification failure, guardrail limits — typically via `.alert` or a single
  clear status indicator).

### Disallowed uses of `.badge` (unless explicitly requested)
- **Supplementary counts & summaries** (e.g., "12 Certificates", "4 Classes",
  "100 Nodes", "+2" nav counters). Use plain text or quiet muted inline text
  instead.
- **Provenance, role, or method labels** (e.g., `Rep`, `Representative`,
  `Transitive`, `Local Draft`, `In Atlas`, `Reference`, `verifiedBy`,
  `Standardized`, `Raw`, `Widest gap`). Prefer plain inline text, table
  columns, or subtle parenthetical muted text (`.muted`).
- **Aliases, abelianizations, or math values wrapped in pills.** Display
  mathematical values in monospace/math typography without pill borders.
- **Stacking multiple badges next to a heading or row.** Avoid badge clusters;
  if a heading needs metadata, put a single quiet muted line beneath it or
  omit it.

## 3. Distinguishing Interactive Controls from Badges

- Keep **functional controls** visually distinct from passive badges:
  - Clickable links and example buttons (`.chip`, `.btn`) and segmented mode
    toggles (`.scope-pill`) exist for interaction, not decoration.
  - Even for interactive chips, prefer plain links or compact lists when
    rendering long collections of IDs (e.g., class members, related properties)
    rather than turning every link into a bordered pill.

## 4. Progressive Disclosure & On-Demand Knowledge (LMFDB "Knowl" Principle)

Pages should feel **calm, sparse, and dynamic** rather than dumping every
definition, proof detail, and metadata caveat onto the screen at once.

- **Extra knowledge on request:** Inspired by LMFDB's *knowls*, keep
  explanations, definitions, decidability notes, and secondary metadata hidden
  until the user clicks a term or disclosure toggle.
- **Clickable terms over inline paragraphs:** Prefer a cleanly marked term
  (e.g., subtle dotted/dashed underline via `.knowledge-link`) that expands a
  concise inline explanation on click, rather than printing explanatory blurbs
  below headings or inside table cells.
- **Expandable sections for secondary data:** Use collapsible disclosures
  (e.g., `<details>` or dynamic expand toggles) for long lists, combinatorial
  invariant tables, proof factor breakdowns, or auxiliary diagnostics so the
  default view stays focused on the primary mathematical object.
- **Never pre-expand supplementary details** unless the user explicitly asks
  for them to be open by default.

## 5. Academic Reference Aesthetics

- **Typography & tables over cards & pills:** Present structured mathematical
  data in clean tables or definition lists with restrained borders.
- **Sparse color:** Use semantic color (`--success`, `--danger`, `--warning`,
  `--accent`) sparingly so it actually signals something meaningful (links,
  primary action, mathematical conflict/proof verdict).
- **Quiet secondary text:** When metadata is worth keeping, render it with
  `.muted` plain text (e.g., `Representative · 4 presentations`) rather than
  bordered pills.
- **No filler prose:** Keep headings and labels crisp; avoid multi-sentence
  instructional callouts or marketing-style hero text unless requested.

## 6. Safe Cleanup Workflow

When the user asks to remove or simplify existing UI clutter across multiple
pages:
1. **Inventory first (no edits):** List every matching element grouped by
   purpose, with file path and exact visible label.
2. **Triage with the user:** Let the user decide per group or item:
   **Keep as badge**, **Demote to plain muted text**, or **Remove**.
3. **Edit surgically & verify:** Apply only the approved changes, keep
   functional controls intact, and verify with `npm run build` / `npm test`.
