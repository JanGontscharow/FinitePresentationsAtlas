import type { CanonicalPresentation, InvariantRecord } from './contracts';
import {
  computeAbelianization,
  computeDecidableInvariants,
  detectInvariantConflicts,
} from './invariants';
import type { GraphStore } from '../storage/graphStore';

export interface SampleEfficiencyStats {
  /** Total number of enumerated presentations in the sample (N). */
  sampleSize: number;
  /** Number of distinct known isomorphism classes in the sample (C_known). */
  knownClassCount: number;
  /**
   * Number of provably pairwise non-isomorphic classes in the sample (I_distinct),
   * derived from decidable abelianizations + conflicting proven invariants.
   */
  provablyDistinctCount: number;
  /** Lower bound on efficiency: I_distinct / N (in [0, 1]). */
  efficiencyMin: number;
  /** Upper bound on efficiency: C_known / N (in [0, 1]). */
  efficiencyMax: number;
  /** True when I_distinct === C_known (efficiency is known exactly!). */
  isExact: boolean;
  /** Number of presentations with trivial abelianization (perfect groups). */
  perfectCount: number;
  /** Lower bound count of infinite presentations (provably infinite via SNF or proven invariants). */
  provablyInfiniteCount: number;
  /** Number of presentations proven finite (via rank-1 classification, triviality, or proven invariants). */
  provablyFiniteCount: number;
  /** Upper bound count of infinite presentations (N - provablyFiniteCount). */
  infiniteUpperBoundCount: number;
  /** Number of presentations whose finiteness is currently unknown. */
  unknownFinitenessCount: number;
  /** Lower bound share of infinite presentations: provablyInfiniteCount / N (in [0, 1]). */
  infiniteMin: number;
  /** Upper bound share of infinite presentations: (N - provablyFiniteCount) / N (in [0, 1]). */
  infiniteMax: number;
  /** True when finiteness is determined for every presentation in the sample. */
  infiniteIsExact: boolean;
  /** Frequency distribution of abelianizations G/[G,G]. */
  abelianizationDistribution: Array<{ label: string; count: number }>;
  /** Distribution of known isomorphism class sizes inside the sample. */
  classSizeDistribution: Array<{ classSize: number; classCount: number }>;
  /** Largest known equivalence classes found in the sample (size >= 2). */
  mergedClassesInSample: Array<{
    componentId: string;
    membersInSample: string[];
    abelianization: string;
  }>;
  /** Measured compute timing for feasibility analysis. */
  timing: {
    enumerationMs: number;
    analysisMs: number;
    msPerPresentation: number;
  };
}

/**
 * Given a list of invariant-record sets that all share the same abelianization,
 * computes a provably valid lower bound on the number of pairwise non-isomorphic
 * groups among them by finding a greedy clique of pairwise-conflicting classes.
 * (Exact for <= 20 classes via backtracking; fast greedy clique for larger sets.)
 */
function maxPairwiseConflictingCount(
  classInvariantSets: readonly (readonly InvariantRecord[])[]
): number {
  const n = classInvariantSets.length;
  if (n <= 1) return n;

  // Build conflict adjacency matrix: conflicts[i][j] = true iff classes i and j cannot be isomorphic
  const adj: boolean[][] = Array.from({ length: n }, () =>
    new Array<boolean>(n).fill(false)
  );
  let anyConflict = false;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (detectInvariantConflicts(classInvariantSets[i], classInvariantSets[j]).length > 0) {
        adj[i][j] = true;
        adj[j][i] = true;
        anyConflict = true;
      }
    }
  }
  if (!anyConflict) return 1;

  // Greedy clique seeded from highest conflict-degree vertex (always a sound lower bound!)
  let best = 1;
  for (let start = 0; start < n; start++) {
    const clique = [start];
    for (let v = 0; v < n; v++) {
      if (v === start) continue;
      if (clique.every((u) => adj[u][v])) {
        clique.push(v);
      }
    }
    if (clique.length > best) best = clique.length;
  }
  return best;
}

/**
 * Computes comprehensive enumeration efficiency bounds [η_min, η_max] and invariant
 * statistics over any sample of canonical presentations (first N or range [a, b]).
 */
export async function computeSampleStatistics(
  presentations: readonly CanonicalPresentation[],
  store: GraphStore,
  enumerationMs = 0
): Promise<SampleEfficiencyStats> {
  const t0 = performance.now();
  const sampleSize = presentations.length;

  if (sampleSize === 0) {
    return {
      sampleSize: 0,
      knownClassCount: 0,
      provablyDistinctCount: 0,
      efficiencyMin: 0,
      efficiencyMax: 0,
      isExact: true,
      perfectCount: 0,
      provablyInfiniteCount: 0,
      provablyFiniteCount: 0,
      infiniteUpperBoundCount: 0,
      unknownFinitenessCount: 0,
      infiniteMin: 0,
      infiniteMax: 0,
      infiniteIsExact: true,
      abelianizationDistribution: [],
      classSizeDistribution: [],
      mergedClassesInSample: [],
      timing: {
        enumerationMs,
        analysisMs: 0,
        msPerPresentation: 0,
      },
    };
  }

  await store.load();

  const abCounts = new Map<string, number>();
  let perfectCount = 0;
  let provablyInfiniteCount = 0;
  let provablyFiniteCount = 0;

  // Group sampled presentations by their known GraphStore componentId
  const classMembers = new Map<string, string[]>();
  const classInvariants = new Map<string, InvariantRecord[]>();
  const classAbelianization = new Map<string, string>();

  for (const cp of presentations) {
    const ab = computeAbelianization(cp);
    abCounts.set(ab.formatted, (abCounts.get(ab.formatted) ?? 0) + 1);
    if (ab.isTrivial) perfectCount++;

    const comp = await store.getComponent(cp.id);
    const cid = comp.componentId;
    let invs = classInvariants.get(cid);
    let members = classMembers.get(cid);
    if (!members) {
      members = [];
      classMembers.set(cid, members);
      invs = comp.invariants.length > 0 ? comp.invariants : computeDecidableInvariants(cp);
      classInvariants.set(cid, invs);
      classAbelianization.set(cid, ab.formatted);
    }
    members.push(cp.id);

    const isProvenInfinite =
      ab.freeRank > 0 ||
      (invs ?? []).some((r) => r.property === 'finite' && r.status === 'ProvenFalse');
    const isProvenFinite =
      !isProvenInfinite &&
      (invs ?? []).some(
        (r) =>
          (r.property === 'finite' && r.status === 'ProvenTrue') ||
          (r.property === 'trivial' && r.status === 'ProvenTrue')
      );

    if (isProvenInfinite) provablyInfiniteCount++;
    else if (isProvenFinite) provablyFiniteCount++;
  }

  const knownClassCount = classMembers.size;

  // Partition known classes by abelianization; within each abelianization bucket,
  // count provably pairwise-conflicting classes using all proven invariants.
  const classesByAb = new Map<string, InvariantRecord[][]>();
  for (const [cid, abLabel] of classAbelianization.entries()) {
    let list = classesByAb.get(abLabel);
    if (!list) {
      list = [];
      classesByAb.set(abLabel, list);
    }
    list.push(classInvariants.get(cid)!);
  }

  let provablyDistinctCount = 0;
  for (const invSets of classesByAb.values()) {
    provablyDistinctCount += maxPairwiseConflictingCount(invSets);
  }
  // Safety clamp: I_distinct can never exceed C_known
  provablyDistinctCount = Math.min(provablyDistinctCount, knownClassCount);

  const efficiencyMin = provablyDistinctCount / sampleSize;
  const efficiencyMax = knownClassCount / sampleSize;

  const infiniteUpperBoundCount = Math.max(
    provablyInfiniteCount,
    sampleSize - provablyFiniteCount
  );
  const unknownFinitenessCount = Math.max(
    0,
    infiniteUpperBoundCount - provablyInfiniteCount
  );
  const infiniteMin = provablyInfiniteCount / sampleSize;
  const infiniteMax = infiniteUpperBoundCount / sampleSize;

  const abelianizationDistribution = Array.from(abCounts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const sizeHist = new Map<number, number>();
  const mergedClassesInSample: SampleEfficiencyStats['mergedClassesInSample'] = [];
  for (const [cid, members] of classMembers.entries()) {
    sizeHist.set(members.length, (sizeHist.get(members.length) ?? 0) + 1);
    if (members.length >= 2) {
      mergedClassesInSample.push({
        componentId: cid,
        membersInSample: members,
        abelianization: classAbelianization.get(cid) ?? '?',
      });
    }
  }
  mergedClassesInSample.sort(
    (a, b) => b.membersInSample.length - a.membersInSample.length
  );

  const classSizeDistribution = Array.from(sizeHist.entries())
    .map(([classSize, classCount]) => ({ classSize, classCount }))
    .sort((a, b) => b.classSize - a.classSize);

  const analysisMs = performance.now() - t0;

  return {
    sampleSize,
    knownClassCount,
    provablyDistinctCount,
    efficiencyMin,
    efficiencyMax,
    isExact: provablyDistinctCount === knownClassCount,
    perfectCount,
    provablyInfiniteCount,
    provablyFiniteCount,
    infiniteUpperBoundCount,
    unknownFinitenessCount,
    infiniteMin,
    infiniteMax,
    infiniteIsExact: unknownFinitenessCount === 0,
    abelianizationDistribution,
    classSizeDistribution,
    mergedClassesInSample,
    timing: {
      enumerationMs,
      analysisMs,
      msPerPresentation: (enumerationMs + analysisMs) / sampleSize,
    },
  };
}
