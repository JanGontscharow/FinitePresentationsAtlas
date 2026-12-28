import type { SignedWord } from '../representation/contracts';
import { invertWord, lenlexLess, rotateWord } from '../representation/freeGroup';

/**
 * Returns the lenlexicographically least representative of `seq` under cyclic
 * rotation and inversion. Direct port of FinitePresentations.jl `rep`.
 */
export function rep(seq: SignedWord): number[] {
  const n = seq.length;
  if (n === 0) return [];
  let best = Array.from(seq);
  for (let q = 1; q < n; q++) {
    const rot = rotateWord(seq, q);
    if (lenlexLess(rot, best)) best = rot;
  }
  const inv = invertWord(seq);
  if (lenlexLess(inv, best)) best = inv;
  for (let q = 1; q < n; q++) {
    const rot = rotateWord(inv, q);
    if (lenlexLess(rot, best)) best = rot;
  }
  return best;
}

/**
 * Lazy streaming generator for all freely and cyclically reduced relators of length
 * `relatorLength` over `genCount` labelled generators that are not abbreviations
 * (every occurring generator appears at least twice), canonically represented up to
 * cyclic rotation and inversion.
 *
 * Because backtracking explores (+1, -1, +2, -2, ...) at every position from left to
 * right, words are yielded directly in exact `lenlex` order with O(relatorLength)
 * memory and instant time-to-first-item even for large ranks and lengths!
 */
export function* streamRepresentativeRelatorsNoAbbr(
  relatorLength: number,
  genCount: number,
  minDistinctGens = 0
): Generator<number[], void, void> {
  if (relatorLength === 0) {
    if (minDistinctGens <= 0) yield [];
    return;
  }
  if (genCount === 0 || relatorLength === 1) return;
  if (minDistinctGens > genCount || 2 * minDistinctGens > relatorLength) return;

  // partialRel[0] = 0 sentinel; partialRel[1..relatorLength] hold the candidate word.
  const partialRel = new Array<number>(relatorLength + 1).fill(0);
  const occurrences = new Array<number>(genCount + 1).fill(0);

  function applyOccurrence(
    generator: number,
    singletonCount: number,
    distinctUsed: number
  ): [number, number, number] {
    const prev = occurrences[generator];
    occurrences[generator] = prev + 1;
    let nextSingletons = singletonCount;
    let nextDistinct = distinctUsed;
    if (prev === 0) {
      nextSingletons += 1;
      nextDistinct += 1;
    } else if (prev === 1) {
      nextSingletons -= 1;
    }
    return [nextSingletons, nextDistinct, prev];
  }

  function leafProbe(
    pos: number,
    candidate: number,
    period: number,
    singletonCount: number,
    distinctUsed: number
  ): boolean {
    if (candidate === -partialRel[1]) return false; // cyclically reduced check
    const prevIdx = pos - period;
    const nextPeriod = candidate === partialRel[prevIdx] ? period : pos;
    if (relatorLength % nextPeriod !== 0) return false; // period check
    if (singletonCount !== 0) return false; // no-abbreviation check
    if (distinctUsed < minDistinctGens) return false; // minimum distinct generators check

    const currentTuple = partialRel.slice(1, relatorLength + 1);
    const inverseTuple = invertWord(currentTuple);
    if (lenlexLess(inverseTuple, currentTuple)) return false;

    for (let q = relatorLength - 1; q >= 1; q--) {
      const rotation = rotateWord(currentTuple, q);
      if (lenlexLess(rotation, currentTuple)) return false;
      const inverseRotation = rotateWord(inverseTuple, q);
      if (lenlexLess(inverseRotation, currentTuple)) return false;
    }
    return true;
  }

  function internalProbe(
    pos: number,
    singletonCount: number,
    distinctUsed: number
  ): boolean {
    const remainingPositions = relatorLength - pos;
    const missingGens = Math.max(0, minDistinctGens - distinctUsed);
    if (singletonCount + 2 * missingGens > remainingPositions) return false;
    for (let q = pos - 1; q >= 1; q--) {
      const len = pos - q;
      for (let k = 0; k < len; k++) {
        const a = partialRel[1 + q + k];
        const b = partialRel[1 + k];
        if (a !== b) {
          const absA = Math.abs(a);
          const absB = Math.abs(b);
          const suffixSmaller = absA !== absB ? absA < absB : a > b;
          if (suffixSmaller) return false;
          break;
        }
      }
    }
    return true;
  }

  function check(
    pos: number,
    candidate: number,
    period: number,
    singletonCount: number,
    distinctUsed: number
  ): boolean {
    if (pos > 1 && candidate === -partialRel[pos - 1]) return false; // freely reduced
    partialRel[pos] = candidate;
    if (pos === relatorLength) {
      return leafProbe(pos, candidate, period, singletonCount, distinctUsed);
    }
    return internalProbe(pos, singletonCount, distinctUsed);
  }

  function* explore(
    pos: number,
    period: number,
    singletonCount: number,
    distinctUsed: number
  ): Generator<number[], void, void> {
    if (pos > relatorLength) {
      yield partialRel.slice(1, relatorLength + 1);
      return;
    }
    const prevIdx = pos - period;
    const startVal = Math.max(1, Math.abs(partialRel[prevIdx]));
    for (let i = startVal; i <= genCount; i++) {
      // Positive occurrence (+i)
      {
        const [nextSingletons, nextDistinct, prevCount] = applyOccurrence(
          i,
          singletonCount,
          distinctUsed
        );
        if (check(pos, i, period, nextSingletons, nextDistinct)) {
          const nextPeriod = i === partialRel[prevIdx] ? period : pos;
          yield* explore(pos + 1, nextPeriod, nextSingletons, nextDistinct);
        }
        occurrences[i] = prevCount;
      }
      // Negative occurrence (-i)
      {
        const [nextSingletons, nextDistinct, prevCount] = applyOccurrence(
          i,
          singletonCount,
          distinctUsed
        );
        const candidate = -i;
        if (check(pos, candidate, period, nextSingletons, nextDistinct)) {
          const nextPeriod = candidate === partialRel[prevIdx] ? period : pos;
          yield* explore(pos + 1, nextPeriod, nextSingletons, nextDistinct);
        }
        occurrences[i] = prevCount;
      }
    }
  }

  partialRel[0] = 0;
  yield* explore(1, 1, 0, 0);
}

/**
 * Eager helper returning all representative relators of length `relatorLength`
 * over `genCount` generators in exact `lenlex` order.
 */
export function generateRepresentativeRelatorsNoAbbr(
  relatorLength: number,
  genCount: number
): number[][] {
  return Array.from(streamRepresentativeRelatorsNoAbbr(relatorLength, genCount));
}
