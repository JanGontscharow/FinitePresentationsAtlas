import type {
  EliminatedAbbreviation,
  GeneratorMap,
  SignedWord,
} from './contracts';
import {
  cyclicallyReduce,
  freelyReduce,
  invertWord,
  rotateWord,
  substituteWord,
} from './freeGroup';

export interface SimplifyResult {
  /** Active generator indices (1..rank) that were NOT eliminated. */
  activeGens: number[];
  /** Cyclically reduced, abbreviation-free relators over `activeGens`. */
  relators: SignedWord[];
  /** Maps every original local generator (1..rank) to a word in `activeGens`. */
  origToActive: GeneratorMap;
  /** Maps each surviving active generator back to itself (1..rank). */
  activeToOrig: GeneratorMap;
  eliminated: EliminatedAbbreviation[];
}

interface CandidateElimination {
  relatorIndex: number;
  generator: number;
  relatorLength: number;
}

function reduceRelators(relators: readonly SignedWord[]): number[][] {
  const out: number[][] = [];
  for (const r of relators) {
    const red = cyclicallyReduce(r);
    if (red.length > 0) out.push(red);
  }
  return out;
}

function findMinLengthCandidates(
  rank: number,
  relators: readonly SignedWord[]
): CandidateElimination[] {
  let minLen = Number.POSITIVE_INFINITY;
  const candidates: CandidateElimination[] = [];

  for (let rIdx = 0; rIdx < relators.length; rIdx++) {
    const rel = relators[rIdx];
    if (rel.length > minLen) continue;

    const counts = new Int32Array(rank + 1);
    for (let i = 0; i < rel.length; i++) {
      counts[Math.abs(rel[i])]++;
    }

    const singletons: number[] = [];
    for (let g = 1; g <= rank; g++) {
      if (counts[g] === 1) singletons.push(g);
    }

    if (singletons.length > 0) {
      if (rel.length < minLen) {
        minLen = rel.length;
        candidates.length = 0;
      }
      for (const g of singletons) {
        candidates.push({ relatorIndex: rIdx, generator: g, relatorLength: rel.length });
      }
    }
  }

  return candidates;
}

function applyEliminationStep(
  relators: readonly SignedWord[],
  relatorIndex: number,
  generator: number
): { nextRelators: number[][]; subWord: number[] } {
  const rel = relators[relatorIndex];
  const pos = rel.findIndex((l) => Math.abs(l) === generator);
  const rotated = rotateWord(rel, pos);
  const genSign = rotated[0] > 0 ? 1 : -1;
  const tail = rotated.slice(1);
  const subWord = genSign === 1 ? invertWord(tail) : tail;
  const invSubWord = invertWord(subWord);

  const nextRelators: number[][] = [];
  for (let idx = 0; idx < relators.length; idx++) {
    if (idx === relatorIndex) continue;
    const cur = relators[idx];
    const replaced: number[] = [];
    for (let i = 0; i < cur.length; i++) {
      const l = cur[i];
      if (l === generator) {
        for (let k = 0; k < subWord.length; k++) replaced.push(subWord[k]);
      } else if (l === -generator) {
        for (let k = 0; k < invSubWord.length; k++) replaced.push(invSubWord[k]);
      } else {
        replaced.push(l);
      }
    }
    const reduced = cyclicallyReduce(replaced);
    if (reduced.length > 0) nextRelators.push(reduced);
  }

  return { nextRelators, subWord };
}

/**
 * Relabeling-invariant abbreviation elimination.
 *
 * Fixes the tie-breaking bug in FinitePresentations.jl's `simplify_presentation`:
 * when multiple minimum-length abbreviation eliminations exist, we evaluate each
 * candidate and prefer the elimination minimizing:
 *   1. Resulting total relator length (after cyclic reduction)
 *   2. Resulting number of relators
 *   3. Canonical presentation ID (via `tieBreakKey`, if provided)
 *
 * Also tracks exact generator maps between the original and simplified presentations.
 */
export function simplifyPresentation(
  rank: number,
  relators: readonly SignedWord[],
  tieBreakKey?: (activeGens: number[], rels: SignedWord[]) => string
): SimplifyResult {
  const eliminatedFlags = new Array<boolean>(rank + 1).fill(false);
  const eliminated: EliminatedAbbreviation[] = [];

  // Map each original local generator 1..rank -> word in current active generators
  const origToActive: GeneratorMap = {};
  for (let g = 1; g <= rank; g++) {
    origToActive[g] = [g];
  }

  let currentRelators = reduceRelators(relators);

  while (true) {
    const candidates = findMinLengthCandidates(rank, currentRelators);
    if (candidates.length === 0) break;

    let chosen: {
      cand: CandidateElimination;
      nextRelators: number[][];
      subWord: number[];
    };

    if (candidates.length === 1) {
      const cand = candidates[0];
      const step = applyEliminationStep(
        currentRelators,
        cand.relatorIndex,
        cand.generator
      );
      chosen = { cand, ...step };
    } else {
      // Score all minimum-length candidates by resulting (totalLength, relatorCount)
      const evaluated = candidates.map((cand) => {
        const step = applyEliminationStep(
          currentRelators,
          cand.relatorIndex,
          cand.generator
        );
        const totalLen = step.nextRelators.reduce((s, r) => s + r.length, 0);
        return { cand, ...step, totalLen, relCount: step.nextRelators.length };
      });

      let bestTotalLen = Number.POSITIVE_INFINITY;
      let bestRelCount = Number.POSITIVE_INFINITY;
      for (const e of evaluated) {
        if (
          e.totalLen < bestTotalLen ||
          (e.totalLen === bestTotalLen && e.relCount < bestRelCount)
        ) {
          bestTotalLen = e.totalLen;
          bestRelCount = e.relCount;
        }
      }

      const tied = evaluated.filter(
        (e) => e.totalLen === bestTotalLen && e.relCount === bestRelCount
      );

      if (tied.length === 1 || !tieBreakKey) {
        chosen = tied[0];
      } else {
        // Relabeling-invariant final tie-break using canonical key of resulting state
        let bestEntry = tied[0];
        let bestKey: string | null = null;
        for (const e of tied) {
          const nextActive: number[] = [];
          for (let g = 1; g <= rank; g++) {
            if (!eliminatedFlags[g] && g !== e.cand.generator) nextActive.push(g);
          }
          const key = tieBreakKey(nextActive, e.nextRelators);
          if (bestKey === null || key < bestKey) {
            bestKey = key;
            bestEntry = e;
          }
        }
        chosen = bestEntry;
      }
    }

    const gen = chosen.cand.generator;
    const subWord = chosen.subWord;
    eliminatedFlags[gen] = true;
    eliminated.push({ generator: gen, replacement: subWord });

    // Update origToActive by substituting gen -> subWord everywhere
    const stepMap: GeneratorMap = {};
    for (let g = 1; g <= rank; g++) {
      stepMap[g] = g === gen ? subWord : [g];
    }
    for (let orig = 1; orig <= rank; orig++) {
      origToActive[orig] = freelyReduce(substituteWord(origToActive[orig], stepMap));
    }

    currentRelators = chosen.nextRelators;
  }

  const activeGens: number[] = [];
  const activeToOrig: GeneratorMap = {};
  for (let g = 1; g <= rank; g++) {
    if (!eliminatedFlags[g]) {
      activeGens.push(g);
      activeToOrig[g] = [g];
    }
  }

  return {
    activeGens,
    relators: currentRelators,
    origToActive,
    activeToOrig,
    eliminated,
  };
}
