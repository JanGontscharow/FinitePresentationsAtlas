import { flattenStandardPresentation } from '../representation/standardId';
import type {
  GeneratorMap,
  SignedWord,
  StandardPresentation,
} from '../representation/contracts';
import {
  compareWordTuples,
  concatWords,
  cyclicallyReduce,
  freelyReduce,
  invertWord,
  rotateWord,
  substituteWord,
} from '../representation/freeGroup';
import { standardizePresentation } from '../enumeration/standardize';

export interface TietzeReachableEntry {
  standard: StandardPresentation;
  /** Map from original presentation's generators to this presentation's generators. */
  phi: GeneratorMap;
  /** Map from this presentation's generators back to original presentation's generators. */
  psi: GeneratorMap;
  depth: number;
}

export interface TietzeSimplifyResult {
  original: StandardPresentation;
  /** Simplest standard presentation discovered (minimum rank, totalLength, relatorCount, id). */
  best: StandardPresentation;
  phi: GeneratorMap;
  psi: GeneratorMap;
  /** True if a strictly simpler (or smaller-ID) presentation than `original` was found. */
  improved: boolean;
  /** All standard presentations reached during bounded search (for meet-in-the-middle). */
  visited: Map<string, TietzeReachableEntry>;
}

export interface TietzeSimplifyOptions {
  /** Maximum number of distinct standard presentations to expand. Default: 80. */
  maxStates?: number;
  /** Allow exploring neighbors up to `original.totalLength + maxLengthIncrease`. Default: 0. */
  maxLengthIncrease?: number;
  /** Maximum BFS/priority depth from the starting presentation. Default: 6. */
  maxDepth?: number;
}

/**
 * Compares two standard presentations by simplicity (100% locale-independent):
 *   1. Fewer generators (rank)
 *   2. Shorter total relator length
 *   3. Fewer relators
 *   4. Standard FinitePresentations.jl LenLex order on relators (a < A < b < B ...)
 *   5. Deterministic UTF-16 code-point order on standard ID
 */
export function comparePresentationSimplicity(
  a: StandardPresentation,
  b: StandardPresentation
): number {
  if (a.rank !== b.rank) return a.rank - b.rank;
  if (a.totalLength !== b.totalLength) return a.totalLength - b.totalLength;
  const relA = a.components.reduce((s, c) => s + c.relators.length, 0);
  const relB = b.components.reduce((s, c) => s + c.relators.length, 0);
  if (relA !== relB) return relA - relB;
  const minComps = Math.min(a.components.length, b.components.length);
  for (let i = 0; i < minComps; i++) {
    const ca = a.components[i];
    const cb = b.components[i];
    if (ca.rank !== cb.rank) return ca.rank - cb.rank;
    const cmp = compareWordTuples(ca.relators, cb.relators);
    if (cmp !== 0) return cmp;
  }
  if (a.components.length !== b.components.length) {
    return a.components.length - b.components.length;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Composes two generator maps: (g -> second(first(g))).
 */
export function composeGeneratorMaps(
  first: GeneratorMap,
  second: GeneratorMap,
  domainRank: number
): GeneratorMap {
  const out: GeneratorMap = {};
  for (let g = 1; g <= domainRank; g++) {
    out[g] = freelyReduce(substituteWord(first[g] ?? [g], second));
  }
  return out;
}

function identityMap(rank: number): GeneratorMap {
  const out: GeneratorMap = {};
  for (let g = 1; g <= rank; g++) out[g] = [g];
  return out;
}

/**
 * Attempts a single Havas substring-search replacement of relator `w` into relator `v`
 * (ported from FinitePresentations.jl/src/Procedures/havas.jl).
 * Returns the shortened cyclically reduced replacement for `v`, or null if no
 * strictly shortening replacement exists.
 */
function havasReplaceOnce(
  w: SignedWord,
  v: SignedWord,
  allowEqualLength = false
): number[] | null {
  const lw = w.length;
  const lv = v.length;
  if (lw === 0 || lv === 0 || lw > lv) return null;

  const minMatch = allowEqualLength
    ? Math.ceil(lw / 2)
    : Math.floor(lw / 2) + 1;
  const wInv = invertWord(w);
  const wForms = [w, wInv];

  let best: number[] | null = null;
  let bestLen = lv;

  for (const wf of wForms) {
    for (let bw = 0; bw < lw; bw++) {
      for (let bv = 0; bv < lv; bv++) {
        // Compute longest cyclic common prefix starting at bw in wf and bv in v
        let matchLen = 0;
        const maxM = Math.min(lw, lv);
        while (
          matchLen < maxM &&
          wf[(bw + matchLen) % lw] === v[(bv + matchLen) % lv]
        ) {
          matchLen++;
        }
        if (matchLen < minMatch) continue;

        // Align wf at bw and v at bv:
        // wf_rot = match * rest_w = 1 => match = rest_w^{-1}
        // v_rot = match * rest_v -> rest_w^{-1} * rest_v
        const wfRot = rotateWord(wf, bw);
        const vRot = rotateWord(v, bv);
        const restWInv = invertWord(wfRot.slice(matchLen));
        const restV = vRot.slice(matchLen);
        const cand = cyclicallyReduce(concatWords(restWInv, restV));
        if (
          cand.length < bestLen ||
          (allowEqualLength && best === null && cand.length === lv)
        ) {
          best = cand;
          bestLen = cand.length;
          if (bestLen === 0) return [];
        }
      }
    }
  }

  return best;
}

/**
 * Repeatedly applies Havas substring-search relator reductions until no strictly
 * length-reducing pair replacement remains (preserves the exact generator set).
 */
export function havasReduceRelators(
  relators: readonly SignedWord[]
): { relators: number[][]; changed: boolean } {
  const cur: number[][] = [];
  for (const r of relators) {
    const cr = cyclicallyReduce(r);
    if (cr.length > 0) cur.push(cr);
  }

  let anyChanged = false;
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 64) {
    changed = false;
    // Sort shorter relators first so they reduce longer ones
    cur.sort((a, b) => a.length - b.length);
    outer: for (let i = 0; i < cur.length; i++) {
      for (let j = 0; j < cur.length; j++) {
        if (i === j) continue;
        const rep = havasReplaceOnce(cur[i], cur[j], false);
        if (rep !== null) {
          if (rep.length === 0) {
            cur.splice(j, 1);
          } else {
            cur[j] = rep;
          }
          changed = true;
          anyChanged = true;
          break outer;
        }
      }
    }
  }

  return { relators: cur, changed: anyChanged };
}

/**
 * Generates all equal-length Havas relator rewrites (useful for escaping plateaus
 * such as turning abab + aa + bb into abAB + aa + bb).
 */
function havasEqualLengthNeighbors(relators: readonly SignedWord[]): number[][][] {
  const results: number[][][] = [];
  if (relators.length < 2) return results;
  for (let i = 0; i < relators.length; i++) {
    for (let j = 0; j < relators.length; j++) {
      if (i === j) continue;
      if (relators[i].length > relators[j].length) continue;
      const rep = havasReplaceOnce(relators[i], relators[j], true);
      if (rep !== null) {
        const next = relators.map((r, idx) => (idx === j ? rep : Array.from(r)));
        results.push(next.filter((r) => r.length > 0));
      }
    }
  }
  return results;
}

/**
 * Applies a single standardization + Havas reduction loop (alternating Havas relator
 * shortening and standard abbreviation elimination until a fixed point is reached),
 * tracking exact generator maps.
 */
function reduceToFixedPoint(
  rank: number,
  relators: readonly SignedWord[]
): {
  standard: StandardPresentation;
  toStandard: GeneratorMap;
  fromStandard: GeneratorMap;
} {
  let curRank = rank;
  let curRels: readonly SignedWord[] = relators;
  let toCur = identityMap(rank);
  let fromCur = identityMap(rank);

  for (let iter = 0; iter < 12; iter++) {
    const havas = havasReduceRelators(curRels);
    const gens = Array.from({ length: curRank }, (_, i) => i + 1);
    const std = standardizePresentation({
      generators: gens,
      relators: havas.relators,
    });

    toCur = composeGeneratorMaps(toCur, std.toStandard, rank);
    fromCur = composeGeneratorMaps(std.fromStandard, fromCur, std.standard.rank);

    const flat = flattenStandardPresentation(std.standard);
    const nextRank = flat.generators.length;
    const nextRels = flat.relators;

    // Check if another Havas pass could reduce further
    const checkHavas = havasReduceRelators(nextRels);
    if (!checkHavas.changed) {
      return {
        standard: std.standard,
        toStandard: toCur,
        fromStandard: fromCur,
      };
    }

    curRank = nextRank;
    curRels = checkHavas.relators;
  }

  const finalGens = Array.from({ length: curRank }, (_, i) => i + 1);
  const finalStd = standardizePresentation({
    generators: finalGens,
    relators: Array.from(curRels),
  });
  return {
    standard: finalStd.standard,
    toStandard: composeGeneratorMaps(toCur, finalStd.toStandard, rank),
    fromStandard: composeGeneratorMaps(
      finalStd.fromStandard,
      fromCur,
      finalStd.standard.rank
    ),
  };
}

interface NielsenMove {
  /** Substitute old generator `i` with `subWord` in relators (oldToNew[i] = subWord). */
  i: number;
  subWord: number[];
  /** Inverse map: newToOld[i] = invSubWord. */
  invSubWord: number[];
}

function generateElementaryNielsenMoves(rank: number): NielsenMove[] {
  const moves: NielsenMove[] = [];
  for (let i = 1; i <= rank; i++) {
    for (let j = 1; j <= rank; j++) {
      if (i === j) continue;
      // Right multiplication: x_i -> y_i y_j^eps (inverse y_i -> x_i x_j^-eps)
      moves.push({ i, subWord: [i, j], invSubWord: [i, -j] });
      moves.push({ i, subWord: [i, -j], invSubWord: [i, j] });
      // Left multiplication: x_i -> y_j^eps y_i (inverse y_i -> x_j^-eps x_i)
      moves.push({ i, subWord: [j, i], invSubWord: [-j, i] });
      moves.push({ i, subWord: [-j, i], invSubWord: [j, i] });
    }
  }
  return moves;
}

/**
 * Runs bounded Havas + Nielsen/Tietze simplification from `sp`, tracking exact
 * invertible generator maps (phi, psi) to every reached standard presentation.
 */
export function simplifyWithTietze(
  sp: StandardPresentation,
  options: TietzeSimplifyOptions = {}
): TietzeSimplifyResult {
  const maxStates = options.maxStates ?? 80;
  const maxLengthIncrease = options.maxLengthIncrease ?? 0;
  const maxDepth = options.maxDepth ?? 6;

  const origRank = sp.rank;
  const flatOrig = flattenStandardPresentation(sp);

  const visited = new Map<string, TietzeReachableEntry>();
  const startEntry: TietzeReachableEntry = {
    standard: sp,
    phi: identityMap(origRank),
    psi: identityMap(origRank),
    depth: 0,
  };
  visited.set(sp.id, startEntry);

  // Immediately run Havas + abbreviation fixed-point reduction on the start state
  const initRed = reduceToFixedPoint(origRank, flatOrig.relators);
  let bestEntry: TietzeReachableEntry = startEntry;

  const queue: TietzeReachableEntry[] = [];

  const registerState = (
    standard: StandardPresentation,
    phi: GeneratorMap,
    psi: GeneratorMap,
    depth: number
  ): void => {
    const existing = visited.get(standard.id);
    if (existing) {
      if (depth < existing.depth) {
        existing.phi = phi;
        existing.psi = psi;
        existing.depth = depth;
      }
      return;
    }
    const entry: TietzeReachableEntry = { standard, phi, psi, depth };
    visited.set(standard.id, entry);
    if (comparePresentationSimplicity(standard, bestEntry.standard) < 0) {
      bestEntry = entry;
    }
    if (depth < maxDepth && visited.size < maxStates) {
      queue.push(entry);
    }
  };

  if (initRed.standard.id !== sp.id) {
    registerState(
      initRed.standard,
      initRed.toStandard,
      initRed.fromStandard,
      1
    );
  }
  queue.push(startEntry);

  let expanded = 0;

  while (queue.length > 0 && expanded < maxStates) {
    // Best-first selection: always expand the simplest queued presentation next
    let bestIdx = 0;
    for (let k = 1; k < queue.length; k++) {
      if (
        comparePresentationSimplicity(queue[k].standard, queue[bestIdx].standard) < 0
      ) {
        bestIdx = k;
      }
    }
    const cur = queue.splice(bestIdx, 1)[0];
    expanded++;

    if (cur.depth >= maxDepth) continue;
    const curRank = cur.standard.rank;
    if (curRank === 0) continue;

    const flatCur = flattenStandardPresentation(cur.standard);
    const maxAllowedLen =
      Math.min(sp.totalLength, bestEntry.standard.totalLength) + maxLengthIncrease;

    // 1) Elementary Nielsen moves
    if (curRank >= 2 && curRank <= 5) {
      const moves = generateElementaryNielsenMoves(curRank);
      for (const mv of moves) {
        if (visited.size >= maxStates) break;

        const oldToNew = identityMap(curRank);
        oldToNew[mv.i] = mv.subWord;

        // Fast length pre-check before full standardization!
        let nextTotalLen = 0;
        let candidateRels: number[][] = [];
        for (const rel of flatCur.relators) {
          const sub = cyclicallyReduce(substituteWord(rel, oldToNew));
          if (sub.length > 0) {
            candidateRels.push(sub);
            nextTotalLen += sub.length;
          }
        }

        // For multi-relator presentations, a Nielsen move may temporarily grow a relator
        // by up to 2 before Havas substring reduction immediately collapses it back down.
        if (
          nextTotalLen > maxAllowedLen &&
          candidateRels.length >= 2 &&
          nextTotalLen <= maxAllowedLen + 2
        ) {
          const havas = havasReduceRelators(candidateRels);
          if (havas.changed) {
            candidateRels = havas.relators;
            nextTotalLen = candidateRels.reduce((s, r) => s + r.length, 0);
          }
        }

        // Check if a singleton generator (abbreviation) was created even if length grew slightly
        if (nextTotalLen > maxAllowedLen) {
          let hasSingleton = false;
          for (const rel of candidateRels) {
            const counts = new Int32Array(curRank + 1);
            for (let t = 0; t < rel.length; t++) counts[Math.abs(rel[t])]++;
            for (let g = 1; g <= curRank; g++) {
              if (counts[g] === 1) {
                hasSingleton = true;
                break;
              }
            }
            if (hasSingleton) break;
          }
          if (!hasSingleton) continue;
        }

        const newToOld = identityMap(curRank);
        newToOld[mv.i] = mv.invSubWord;

        const red = reduceToFixedPoint(curRank, candidateRels);
        if (red.standard.totalLength > maxAllowedLen && red.standard.rank >= curRank) {
          continue;
        }

        const stepToRed = composeGeneratorMaps(oldToNew, red.toStandard, curRank);
        const redToStep = composeGeneratorMaps(
          red.fromStandard,
          newToOld,
          red.standard.rank
        );

        const nextPhi = composeGeneratorMaps(cur.phi, stepToRed, origRank);
        const nextPsi = composeGeneratorMaps(redToStep, cur.psi, red.standard.rank);

        registerState(red.standard, nextPhi, nextPsi, cur.depth + 1);
      }
    }

    // 2) Equal-length Havas relator swaps (for multi-relator presentations)
    if (flatCur.relators.length >= 2 && visited.size < maxStates) {
      const swaps = havasEqualLengthNeighbors(flatCur.relators);
      for (const nextRels of swaps) {
        if (visited.size >= maxStates) break;
        const red = reduceToFixedPoint(curRank, nextRels);
        if (red.standard.totalLength > maxAllowedLen && red.standard.rank >= curRank) {
          continue;
        }
        const nextPhi = composeGeneratorMaps(cur.phi, red.toStandard, origRank);
        const nextPsi = composeGeneratorMaps(
          red.fromStandard,
          cur.psi,
          red.standard.rank
        );
        registerState(red.standard, nextPhi, nextPsi, cur.depth + 1);
      }
    }
  }

  return {
    original: sp,
    best: bestEntry.standard,
    phi: bestEntry.phi,
    psi: bestEntry.psi,
    improved: bestEntry.standard.id !== sp.id,
    visited,
  };
}

function replaceSubwordBest(
  rel: SignedWord,
  sub: SignedWord,
  newGen: number
): number[] {
  const n = rel.length;
  const k = sub.length;
  const subInv = invertWord(sub);
  let best = Array.from(rel);

  for (let rot = 0; rot < n; rot++) {
    const r = rotateWord(rel, rot);
    const out: number[] = [];
    let i = 0;
    while (i < n) {
      let matchPos = i + k <= n;
      for (let j = 0; matchPos && j < k; j++) {
        if (r[i + j] !== sub[j]) matchPos = false;
      }
      if (matchPos) {
        out.push(newGen);
        i += k;
        continue;
      }
      let matchNeg = i + k <= n;
      for (let j = 0; matchNeg && j < k; j++) {
        if (r[i + j] !== subInv[j]) matchNeg = false;
      }
      if (matchNeg) {
        out.push(-newGen);
        i += k;
        continue;
      }
      out.push(r[i]);
      i++;
    }
    const red = cyclicallyReduce(out);
    if (red.length < best.length) best = red;
  }
  return best;
}

/**
 * Generates non-Nielsen Tietze (T3+T4) subword-swap neighbors of `cp`:
 * introduces a new generator c = w for a cyclic subword w of length 2..maxSubLen,
 * rewrites occurrences of w / w^{-1} to c / c^{-1}, and explicitly eliminates any
 * old generator x_i that now appears once in a rewritten relator.
 *
 * This discovers genuine non-Nielsen isomorphisms such as
 * <a, b | a^5 b^2> ~= <a, b | a^3 b^2 a^2 b^2> (via c = a^2, eliminating a).
 */
export function findTietzeSubwordSwaps(
  sp: StandardPresentation,
  options: { maxSubwordLength?: number; maxLengthIncrease?: number } = {}
): Map<string, TietzeReachableEntry> {
  const maxSubLen = options.maxSubwordLength ?? 4;
  const maxLengthIncrease = options.maxLengthIncrease ?? 2;

  const flat = flattenStandardPresentation(sp);
  const r = flat.generators.length;
  const found = new Map<string, TietzeReachableEntry>();
  if (r === 0 || flat.relators.length === 0) return found;

  const subwordSet = new Map<string, number[]>();
  for (const rel of flat.relators) {
    const n = rel.length;
    for (let len = 2; len <= Math.min(maxSubLen, n - 1); len++) {
      for (let i = 0; i < n; i++) {
        const w: number[] = [];
        for (let k = 0; k < len; k++) w.push(rel[(i + k) % n]);
        const rw = freelyReduce(w);
        if (rw.length !== len) continue;
        const key = rw.join(',');
        if (!subwordSet.has(key)) subwordSet.set(key, rw);
      }
    }
  }

  const newGen = r + 1;
  const maxAllowedLen = sp.totalLength + maxLengthIncrease;

  for (const sub of subwordSet.values()) {
    const defRel = concatWords([-newGen], sub);
    const replaced = flat.relators.map((rel) =>
      replaceSubwordBest(rel, sub, newGen)
    );
    const augRels: SignedWord[] = [defRel, ...replaced];

    const fromAug: GeneratorMap = {};
    for (let g = 1; g <= r; g++) fromAug[g] = [g];
    fromAug[newGen] = sub;

    for (let rIdx = 1; rIdx < augRels.length; rIdx++) {
      const rel = augRels[rIdx];
      // Count occurrences of each old generator 1..r in this rewritten relator
      const occCount = new Int32Array(r + 1);
      const occPos = new Int32Array(r + 1);
      const occSign = new Int8Array(r + 1);
      for (let i = 0; i < rel.length; i++) {
        const g = Math.abs(rel[i]);
        if (g <= r) {
          occCount[g]++;
          occPos[g] = i;
          occSign[g] = rel[i] > 0 ? 1 : -1;
        }
      }

      for (let elimG = 1; elimG <= r; elimG++) {
        if (occCount[elimG] !== 1) continue;
        const pos = occPos[elimG];
        const sign = occSign[elimG];
        const suffixPrefix = concatWords(rel.slice(pos + 1), rel.slice(0, pos));
        const replacement = sign > 0 ? invertWord(suffixPrefix) : suffixPrefix;

        const elimMap: GeneratorMap = {};
        const remGens: number[] = [];
        for (let g = 1; g <= newGen; g++) {
          if (g === elimG) {
            elimMap[g] = replacement;
          } else {
            elimMap[g] = [g];
            remGens.push(g);
          }
        }

        const newRels: number[][] = [];
        let newTotalLen = 0;
        for (let i = 0; i < augRels.length; i++) {
          if (i === rIdx) continue;
          const w = cyclicallyReduce(substituteWord(augRels[i], elimMap));
          if (w.length > 0) {
            newRels.push(w);
            newTotalLen += w.length;
          }
        }
        // Loose pre-filter before full standardization (standardization may eliminate more)
        if (newTotalLen > maxAllowedLen + 6) continue;

        const std = standardizePresentation({
          generators: remGens,
          relators: newRels,
        });
        if (std.standard.id === sp.id) continue;
        if (
          std.standard.totalLength > maxAllowedLen &&
          std.standard.rank >= r
        ) {
          continue;
        }
        if (found.has(std.standard.id)) continue;

        const phi: GeneratorMap = {};
        for (let g = 1; g <= r; g++) {
          const inRem = g === elimG ? replacement : [g];
          phi[g] = freelyReduce(substituteWord(inRem, std.toStandard));
        }
        const psi: GeneratorMap = {};
        for (let c = 1; c <= std.standard.rank; c++) {
          psi[c] = freelyReduce(substituteWord(std.fromStandard[c], fromAug));
        }

        found.set(std.standard.id, {
          standard: std.standard,
          phi,
          psi,
          depth: 1,
        });
      }
    }
  }

  return found;
}
