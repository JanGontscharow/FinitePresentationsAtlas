---
name: voice-intake
description: >-
  Use this skill automatically whenever the user provides an unstructured,
  stream-of-consciousness, or spoken/dictated prompt covering multiple ideas,
  feedback items, or loosely connected requirements. Distills every distinct
  point into a structured checklist, resolves ambiguities interactively before
  editing code, and ensures no spoken detail is silently dropped.
---

# Voice Intake Workflow

When the user speaks freely in an unconstrained monologue or brain dump, separate
**capturing and aligning** from **executing** so every point is preserved and
misunderstandings are caught before any files are modified.

## Step 1: Complete Capture (Zero Silent Drops)

1. Read the entire prompt carefully, respecting verbal signposts and inline
   self-corrections (e.g., *"actually scratch that..."*, *"non-negotiable"*,
   *"nice-to-have"*, *"separate thought"*).
2. Extract **every distinct point** into a numbered list grouped by category:
   - **Bugs / Unexpected Behavior**
   - **Features / UX Changes**
   - **Constraints / Non-Negotiables**
   - **Nice-to-Haves / Open Thoughts**
3. Do not silently merge, omit, or reinterpret points.

## Step 2: Fact-Find in the Codebase First

Before asking the user questions, inspect the relevant files in the workspace
to answer factual questions directly (e.g., locating bug root causes, checking
existing limits, labels, or component structures). Never ask the user to recall
facts that can be verified directly from the code.

## Step 3: Interactive Clarification Rounds

1. Identify all genuine product, UX, or architectural decisions that cannot be
   determined from the codebase alone, plus any ambiguities or contradictions
   in the spoken dump.
2. Briefly confirm every point captured (and mention any root causes already
   identified during fact-finding).
3. Use `ask_question` to present the ready frontier of decisions together,
   putting a `(Recommended)` option first for each question.
4. Work in rounds if earlier answers unlock follow-up branches — keep asking
   until every open question or ambiguity is fully resolved. Do not edit project
   code while questions remain open.

## Step 4: State the Plan & Execute Immediately

1. As soon as all open questions are resolved, present a brief, comprehensive
   numbered plan covering **every single point** from the original spoken dump
   together with the agreed decisions.
2. **Do not pause to ask for plan approval** — begin executing the plan
   immediately in the same turn (using `update_steps` and starting the first
   implementation calls right away).
