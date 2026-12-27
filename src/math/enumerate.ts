import {
  buildCanonicalComponent,
  buildCanonicalPresentation,
} from './canonicalId';
import type {
  CanonicalComponent,
  EnumerateResult,
  PartitionSpec,
  SignedWord,
} from './contracts';
import {
  applySignedPermutation,
  compareWordsLenLex,
  generateHyperoctahedralGroup,
  lenlexLess,
  tupleLess,
  wordTuplesEqual,
} from './freeGroup';
import { normalizeComponentBranchAndBound } from './normalize';
import { rep, streamRepresentativeRelatorsNoAbbr } from './representativeRelator';
import { RelatorUnionFind } from './unionFind';

export interface GuardrailConfig {
  maxRank: number;
  maxTotalLength: number;
  maxSingleRelatorLength: number;
}

/**
 * Relaxed latency-oriented guardrails: because enumeration now streams relators
 * lazily and uses exact branch-and-bound canonicality for rank >= 6, total bucket
 * cardinality no longer blocks lazy browsing.
 */
export const DEFAULT_GUARDRAIL: GuardrailConfig = {
  maxRank: 10,
  maxTotalLength: 32,
  maxSingleRelatorLength: 20,
};

/**
 * Normalizes a partition to descending order and groups identical lengths into
 * `[length, multiplicity]` pairs (matching Julia's `parse_multiplicities`).
 */
export function parseMultiplicities(
  partition: readonly number[]
): [number, number][] {
  const sorted = partition.filter((x) => x > 0).sort((a, b) => b - a);
  const result: [number, number][] = [];
  if (sorted.length === 0) return result;
  let current = sorted[0];
  let count = 1;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === current) {
      count++;
    } else {
      result.push([current, count]);
      current = sorted[i];
      count = 1;
    }
  }
  result.push([current, count]);
  return result;
}

/**
 * Generates all integer partitions of `totalLength` in the same order as
 * Julia's `reverse(Combinatorics.integer_partitions(totalLength))`:
 * fewer parts first, and within a fixed part count, descending lexicographically.
 */
export function integerPartitions(totalLength: number): number[][] {
  if (totalLength === 0) return [[]];
  const all: number[][] = [];

  function genFixedParts(
    remaining: number,
    partsLeft: number,
    maxPart: number,
    prefix: number[]
  ): void {
    if (partsLeft === 1) {
      if (remaining >= 1 && remaining <= maxPart) {
        all.push([...prefix, remaining]);
      }
      return;
    }
    const minNext = Math.ceil(remaining / partsLeft);
    const maxNext = Math.min(maxPart, remaining - (partsLeft - 1));
    for (let next = maxNext; next >= minNext; next--) {
      prefix.push(next);
      genFixedParts(remaining - next, partsLeft - 1, next, prefix);
      prefix.pop();
    }
  }

  for (let k = 1; k <= totalLength; k++) {
    genFixedParts(totalLength, k, totalLength, []);
  }
  return all;
}

export function isPartitionFeasible(
  maxgen: number,
  partition: readonly number[]
): boolean {
  const parts = partition.filter((x) => x > 0);
  if (parts.length === 0) return maxgen === 1;
  if (parts.some((l) => l < 2)) return false;
  const totalCapacity = parts.reduce((sum, l) => sum + Math.floor(l / 2), 0);
  // Exact connectivity + no-abbreviation bound: sum floor(l_i/2) >= r + k - 1
  return totalCapacity >= maxgen + parts.length - 1;
}

/**
 * Combinatorial upper bound on cyclically reduced necklaces before relabeling symmetry:
 *   B(r, l_1, ..., l_k) = prod_i (2r * (2r - 1)^(l_i - 1) / l_i)
 */
export function estimateCombinatorialUpperBound(spec: PartitionSpec): number {
  const r = spec.maxgen;
  if (r <= 0) return 1;
  const parts = spec.partition.filter((x) => x > 0);
  if (!isPartitionFeasible(r, parts)) return 0;
  if (parts.length === 0) return r === 1 ? 1 : 0;

  let bound = 1;
  for (const l of parts) {
    const factor = (2 * r * Math.pow(2 * r - 1, l - 1)) / l;
    bound *= factor;
    if (!Number.isFinite(bound) || bound > 1e15) return Number.POSITIVE_INFINITY;
  }
  return Math.ceil(bound);
}

export function checkPartitionGuardrail(
  spec: PartitionSpec,
  config: GuardrailConfig = DEFAULT_GUARDRAIL
): { blocked: boolean; reason?: string; estimatedUpperBound: number } {
  const parts = spec.partition.filter((x) => x > 0);
  const totalLength = parts.reduce((s, x) => s + x, 0);
  const maxPart = parts.reduce((m, x) => Math.max(m, x), 0);
  const estimatedUpperBound = estimateCombinatorialUpperBound(spec);

  if (estimatedUpperBound === 0) {
    return { blocked: false, estimatedUpperBound: 0 };
  }
  if (spec.maxgen > config.maxRank) {
    return {
      blocked: true,
      estimatedUpperBound,
      reason: `Rank ${spec.maxgen} exceeds the interactive browse limit (max rank ${config.maxRank}). Use the Normalizer to look up specific presentations directly.`,
    };
  }
  if (totalLength > config.maxTotalLength) {
    return {
      blocked: true,
      estimatedUpperBound,
      reason: `Total relator length ${totalLength} exceeds the interactive browse limit (max total length ${config.maxTotalLength}). Use the Normalizer to jump directly to a presentation.`,
    };
  }
  if (maxPart > config.maxSingleRelatorLength) {
    return {
      blocked: true,
      estimatedUpperBound,
      reason: `Single relator length ${maxPart} exceeds the interactive streaming limit (max ${config.maxSingleRelatorLength}). Use the Normalizer for direct lookup.`,
    };
  }
  return { blocked: false, estimatedUpperBound };
}

/**
 * Lazy prefix-memoizing stream over `streamRepresentativeRelatorsNoAbbr(len, maxgen)`.
 * Allows multiple recursion levels to iterate from index 0 while pulling new relators
 * only as needed, making time-to-first-item instantaneous even for huge buckets!
 */
class LazyRelatorStream {
  private readonly cache: number[][] = [];
  private readonly gen: Generator<number[], void, void>;
  private exhausted = false;

  constructor(len: number, maxgen: number, minDistinctGens = 0) {
    this.gen = streamRepresentativeRelatorsNoAbbr(len, maxgen, minDistinctGens);
  }

  *iterate(startIndex = 0): Generator<{ word: number[]; index: number }, void, void> {
    let idx = startIndex;
    while (true) {
      if (idx < this.cache.length) {
        yield { word: this.cache[idx], index: idx };
        idx++;
        continue;
      }
      if (this.exhausted) return;
      const next = this.gen.next();
      if (next.done) {
        this.exhausted = true;
        return;
      }
      this.cache.push(next.value);
      yield { word: next.value, index: idx };
      idx++;
    }
  }
}

/**
 * Resumable, truly streaming generator port of FinitePresentations.jl's
 * `generate_presentations_orderly_by_partition`.
 *
 * - Relators of each length are streamed lazily on demand (no upfront collection!).
 * - For rank <= 5, uses exact hyperoctahedral stabilizer refinement.
 * - For rank >= 6, uses exact branch-and-bound canonicality checking so B_r (size 2^r r!)
 *   is never materialized in memory.
 */
export function* generatePresentationsOrderlyByPartition(
  partition: readonly number[],
  maxgen: number
): Generator<CanonicalComponent, void, void> {
  const partmult = parseMultiplicities(partition);
  if (partmult.length === 0) {
    if (maxgen === 1) {
      yield buildCanonicalComponent(1, []);
    }
    return;
  }

  for (const [len] of partmult) {
    if (len < 2) return;
  }
  const relatorCount = partmult.reduce((sum, [, count]) => sum + count, 0);
  const totalCapacity = partmult.reduce(
    (sum, [len, count]) => sum + Math.floor(len / 2) * count,
    0
  );
  if (totalCapacity < maxgen + relatorCount - 1) return;

  const relatorStreams = partmult.map(([len, count], bIdx) => {
    // Only when this is the sole relator in the entire partition must it contain all `maxgen` gens;
    // otherwise any single relator in block bIdx needs at least maxgen - (totalCapacity - floor(len/2)) gens.
    const otherCapacity = totalCapacity - Math.floor(len / 2);
    const minDistinct =
      bIdx === 0 && count === 1 && partmult.length === 1
        ? maxgen
        : Math.max(0, maxgen - otherCapacity);
    return new LazyRelatorStream(len, maxgen, minDistinct);
  });
  const useExactStabilizer = maxgen <= 5;
  const hyperoctahedralGroup = useExactStabilizer
    ? generateHyperoctahedralGroup(maxgen)
    : [];

  const relators: SignedWord[] = [];
  const usedGenerators = new Array<boolean>(maxgen + 1).fill(false);
  const unionFind = new RelatorUnionFind();

  function unusedGenCount(): number {
    let unused = 0;
    for (let g = 1; g <= maxgen; g++) {
      if (!usedGenerators[g]) unused++;
    }
    return unused;
  }

  function checkTopology(lengthIndex: number, subIndex: number): boolean {
    let remainingCapacity = 0;
    for (let i = lengthIndex; i < partmult.length; i++) {
      remainingCapacity += Math.floor(partmult[i][0] / 2) * partmult[i][1];
    }
    remainingCapacity -= Math.floor(partmult[lengthIndex][0] / 2) * subIndex;
    if (unusedGenCount() > remainingCapacity) return false;
    if (unionFind.count - 1 > remainingCapacity) return false;
    return true;
  }

  function* explore(
    lengthIndex: number,
    subIndex: number,
    minRelatorIndex: number,
    currentStab: number[][],
    blockStartStab: number[][],
    blockWords: SignedWord[]
  ): Generator<CanonicalComponent, void, void> {
    if (lengthIndex >= partmult.length) {
      yield buildCanonicalComponent(maxgen, relators.slice());
      return;
    }

    const startingBlock = subIndex === 1;
    const activeBlockStab = startingBlock ? currentStab : blockStartStab;
    const activeBlockWords = startingBlock ? [] : blockWords;
    const lastBlockWord =
      subIndex > 1 ? activeBlockWords[activeBlockWords.length - 1] : null;

    const stream = relatorStreams[lengthIndex];

    for (const { word, index: candIndex } of stream.iterate(minRelatorIndex)) {
      if (lastBlockWord !== null && !lenlexLess(lastBlockWord, word)) {
        continue;
      }

      const previousUsed = usedGenerators.slice();
      const wordGens = new Set<number>();
      for (let i = 0; i < word.length; i++) {
        const g = Math.abs(word[i]);
        usedGenerators[g] = true;
        wordGens.add(g);
      }

      const oldUf = unionFind.snapshot();
      unionFind.addComponent(wordGens);

      if (!checkTopology(lengthIndex, subIndex)) {
        unionFind.rollback(oldUf);
        for (let g = 1; g <= maxgen; g++) usedGenerators[g] = previousUsed[g];
        continue;
      }

      const candidateBlock = [...activeBlockWords, word];
      let nextStab: number[][] = [];
      let isCanonical = true;

      if (useExactStabilizer) {
        for (let p = 0; p < activeBlockStab.length; p++) {
          const perm = activeBlockStab[p];
          const imageBlock = candidateBlock
            .map((rel) => rep(applySignedPermutation(rel, perm)))
            .sort(compareWordsLenLex);
          if (tupleLess(imageBlock, candidateBlock)) {
            isCanonical = false;
            break;
          }
          if (wordTuplesEqual(imageBlock, candidateBlock)) {
            nextStab.push(perm);
          }
        }
      } else {
        // High-rank exact branch-and-bound canonicality check (no 2^r r! allocation)
        const candidateAll = [...relators, word];
        const { component } = normalizeComponentBranchAndBound(maxgen, candidateAll);
        isCanonical = wordTuplesEqual(component.relators, candidateAll);
      }

      if (isCanonical) {
        relators.push(word);
        const finishingBlock = subIndex === partmult[lengthIndex][1];
        const nextLengthIndex = finishingBlock ? lengthIndex + 1 : lengthIndex;
        const nextSubIndex = finishingBlock ? 1 : subIndex + 1;
        const nextMinIdx = finishingBlock ? 0 : candIndex + 1;
        const nextCurrentStab = finishingBlock ? nextStab : currentStab;

        yield* explore(
          nextLengthIndex,
          nextSubIndex,
          nextMinIdx,
          nextCurrentStab,
          activeBlockStab,
          candidateBlock
        );

        relators.pop();
      }

      unionFind.rollback(oldUf);
      for (let g = 1; g <= maxgen; g++) usedGenerators[g] = previousUsed[g];
    }
  }

  yield* explore(0, 1, 0, hyperoctahedralGroup, [], []);
}

/**
 * Generates all connected, abbreviation-free canonical presentations of exact
 * `totalLength` and `maxgen`, matching FinitePresentations.jl `generate_presentations_orderly`.
 */
export function* generatePresentationsOrderly(
  totalLength: number,
  maxgen: number
): Generator<CanonicalComponent, void, void> {
  for (const partition of integerPartitions(totalLength)) {
    yield* generatePresentationsOrderlyByPartition(partition, maxgen);
  }
}

/**
 * Stateless slice helper implementing the AtlasMathEngine.enumerate contract.
 */
export function enumeratePartitionSlice(
  spec: PartitionSpec,
  offset: number,
  limit: number,
  guardrail: GuardrailConfig = DEFAULT_GUARDRAIL
): EnumerateResult {
  const check = checkPartitionGuardrail(spec, guardrail);
  if (check.blocked) {
    return {
      items: [],
      hasMore: false,
      estimatedUpperBound: check.estimatedUpperBound,
      blockedByGuardrail: true,
      guardrailReason: check.reason,
    };
  }

  const items = [];
  let idx = 0;
  let hasMore = false;
  const gen = generatePresentationsOrderlyByPartition(spec.partition, spec.maxgen);
  for (const comp of gen) {
    if (idx < offset) {
      idx++;
      continue;
    }
    if (items.length < limit) {
      items.push(buildCanonicalPresentation([comp]));
      idx++;
    } else {
      hasMore = true;
      break;
    }
  }

  return {
    items,
    hasMore,
    estimatedUpperBound: check.estimatedUpperBound,
    blockedByGuardrail: false,
  };
}
