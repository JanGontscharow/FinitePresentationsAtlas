---
name: voice-intake
description: >-
  Use this skill automatically whenever the user provides an unstructured,
  stream-of-consciousness, or spoken/dictated prompt covering multiple ideas,
  feedback items, or loosely connected requirements — or flags a deferred
  reflection such as "I need to think about X". Distills every distinct point
  into a structured checklist, logs deferred reflections to
  OPEN_QUESTIONS.local.md, resolves ambiguities interactively before editing
  code, and ensures no spoken detail is silently dropped.
---

# Voice Intake Workflow

When the user speaks freely in an unconstrained monologue or brain dump, separate
**capturing and aligning** from **executing** so every point is preserved and
misunderstandings are caught before any files are modified.

## Step 1: Complete Capture (Zero Silent Drops)

1. Read the entire prompt carefully, respecting verbal signposts and inline
   self-corrections (e.g., *"actually scratch that..."*, *"non-negotiable"*,
   *"nice-to-have"*, *"separate thought"*, *"I need to think about..."*).
2. Extract **every distinct point** into a numbered list grouped by category:
   - **Bugs / Unexpected Behavior**
   - **Features / UX Changes**
   - **Constraints / Non-Negotiables**
   - **Nice-to-Haves / Open Thoughts**
   - **Open Questions to Think About** *(deferred reflections for the user)*
3. Do not silently merge, omit, or reinterpret points.

### Capturing "I Need to Think About..." Items (`OPEN_QUESTIONS.local.md`)

Whenever the user flags a topic as something they want to reflect on later
(e.g., *"I need to think about X"*, *"I need to think more about Y"*, *"that's
a bigger question I still need to figure out"*):

1. **Append it immediately** under `## Open` in `OPEN_QUESTIONS.local.md` at the
   repo root (create the file with `## Open` and `## Resolved` sections if it
   does not exist). This file is gitignored (`*.local.md`) and serves as the
   user's running list of central project questions.
2. **Check for duplicates first**: read `OPEN_QUESTIONS.local.md` before
   editing. If an open item already covers the same topic, update or expand it
   rather than adding a duplicate entry.
3. **Keep each entry crisp and reflective**, using this format:
   `- [ ] **<Short topic>**: <Central question phrased clearly> *(YYYY-MM-DD — <brief context from the discussion>)*`
4. **Confirm what was logged** in a brief note in your reply so the user knows
   it was saved.
5. **Do not force a decision in Step 3** on items the user explicitly deferred
   to think about later. Only ask about a temporary default if an active code
   change in the current request cannot proceed without one.

## Step 2: Fact-Find in the Codebase First

Before asking the user questions, inspect the relevant files in the workspace
to answer factual questions directly (e.g., locating bug root causes, checking
existing limits, labels, or component structures). Never ask the user to recall
facts that can be verified directly from the code.

## Step 3: Interactive Clarification Rounds

1. Identify all genuine product, UX, or architectural decisions that cannot be
   determined from the codebase alone, plus any ambiguities or contradictions
   in the spoken dump (excluding deferred items logged to
   `OPEN_QUESTIONS.local.md`).
2. Briefly confirm every point captured (noting any root causes found during
   fact-finding and any questions logged to `OPEN_QUESTIONS.local.md`).
3. Use `ask_question` to present the ready frontier of decisions together,
   putting a `(Recommended)` option first for each question.
4. Work in rounds if earlier answers unlock follow-up branches — keep asking
   until every open question or ambiguity is fully resolved. Do not edit project
   code while questions remain open (logging deferred reflections to
   `OPEN_QUESTIONS.local.md` is allowed immediately).

## Step 4: State the Plan & Execute Immediately

1. As soon as all open questions are resolved, present a brief, comprehensive
   numbered plan covering **every single point** from the original spoken dump
   together with the agreed decisions.
2. **Do not pause to ask for plan approval** — begin executing the plan
   immediately in the same turn (using `update_steps` and starting the first
   implementation calls right away).
