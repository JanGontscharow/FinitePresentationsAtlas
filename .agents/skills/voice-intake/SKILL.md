---
name: voice-intake
description: >-
  Use this skill automatically whenever the user provides an unstructured,
  stream-of-consciousness, or spoken/dictated prompt covering multiple ideas,
  feedback items, or loosely connected requirements — or voices deferred
  questions, parked ideas, or core project intuitions. Distills every distinct
  point into a structured checklist, maintains THINKING.local.md, resolves
  ambiguities interactively before editing code, and ensures no spoken detail
  is silently dropped.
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
   - **Open Questions, Parked Ideas & Core Intuitions** *(logged to `THINKING.local.md`)*
3. Do not silently merge, omit, or reinterpret points.

### Maintaining `THINKING.local.md` (Questions, Parked Ideas & Principles)

Keep `THINKING.local.md` at the repo root (gitignored via `*.local.md`) as a
short, scannable, living thinking file with three sections:
- `## Open Questions` (`- [ ] **Topic**: One crisp sentence.`)
- `## Parked Ideas` (`- [ ] **Topic**: One crisp sentence.`)
- `## Core Principles & Intuitions` (`- **Topic**: One crisp sentence.`)

Rules:
1. **Auto-log immediately** during voice chats whenever the user voices:
   - a deferred reflection or open question (*"I need to think about X..."*),
   - an unacted-on feature/UX idea parked for later, or
   - a core principle or intuition about the project.
   Skip transient bug fixes and tasks being implemented right away.
2. **Ultra-short 1-line points**: bold topic + one crisp sentence. No dates,
   no long parentheticals, and no `## Resolved` archive.
3. **Avoid duplicates**: read `THINKING.local.md` before editing. If an
   existing bullet covers the same topic, sharpen or update it in place rather
   than adding a duplicate.
4. **Delete resolved items**: whenever a later conversation settles an open
   question or implements a parked idea, delete that item from
   `THINKING.local.md` so the file stays ultra-short.
5. **Confirm changes briefly**: note in your reply what was added, updated, or
   removed in `THINKING.local.md`.
6. **Do not touch `NOTES.local.md`**: leave `NOTES.local.md` strictly as the
   user's manual scratchpad unless the user explicitly asks you to read or edit
   it.
7. **Do not force decisions in Step 3** on deferred questions or parked ideas
   unless an active code change in the current request strictly needs a
   temporary default.

## Step 2: Fact-Find in the Codebase First

Before asking the user questions, inspect the relevant files in the workspace
to answer factual questions directly (e.g., locating bug root causes, checking
existing limits, labels, or component structures). Never ask the user to recall
facts that can be verified directly from the code.

## Step 3: Interactive Clarification Rounds

1. Identify all genuine product, UX, or architectural decisions that cannot be
   determined from the codebase alone, plus any ambiguities or contradictions
   in the spoken dump (excluding deferred questions and parked ideas logged to
   `THINKING.local.md`).
2. Briefly confirm every point captured (noting any root causes found during
   fact-finding and any updates made to `THINKING.local.md`).
3. Use `ask_question` to present the ready frontier of decisions together,
   putting a `(Recommended)` option first for each question.
4. Work in rounds if earlier answers unlock follow-up branches — keep asking
   until every open question or ambiguity is fully resolved. Do not edit project
   code while questions remain open (updating `THINKING.local.md` is allowed
   immediately).

## Step 4: State the Plan & Execute Immediately

1. As soon as all open questions are resolved, present a brief, comprehensive
   numbered plan covering **every single point** from the original spoken dump
   together with the agreed decisions.
2. **Do not pause to ask for plan approval** — begin executing the plan
   immediately in the same turn (using `update_steps` and starting the first
   implementation calls right away).
