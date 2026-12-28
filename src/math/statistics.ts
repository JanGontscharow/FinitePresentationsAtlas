import type { InvariantRecord, StandardPresentation } from './contracts';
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
  /** Number of known isomorphism classes in the sample that are provably infinite. */
  knownInfiniteClassCount: number;
  /** Number of known isomorphism classes in the sample that are provably finite. */
  knownFiniteClassCount: number;
  /** Number of known isomorphism classes in the sample whose finiteness is unknown. */
  unknownFinitenessClassCount: number;
  /** Lower bound on distinct infinite groups up to isomorphism (pairwise non-isomorphic provably infinite classes). */
  infiniteGroupCountMin: number;
  /** Upper bound on distinct infinite groups up to isomorphism (knownInfiniteClassCount + unknownFinitenessClassCount). */
  infiniteGroupCountMax: number;
  /** Lower bound on distinct finite groups up to isomorphism (pairwise non-isomorphic provably finite classes). */
  finiteGroupCountMin: number;
  /** Lower bound on share of distinct groups (up to isomorphism) that are infinite: G_inf_min / (G_inf_min + C_fin + C_unk). */
  infiniteShareMin: number;
  /** Upper bound on share of distinct groups (up to isomorphism) that are infinite: G_inf_max / (G_inf_max + G_fin_min). */
  infiniteShareMax: number;
  /** True when the exact number of distinct infinite groups up to isomorphism is known. */
  infiniteCountIsExact: boolean;
  /** True when the exact share of distinct groups (up to isomorphism) that are infinite is known. */
  infiniteShareIsExact: boolean;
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

function invariantSetSignature(records: readonly InvariantRecord[]): string {
  return records
    .filter((r) => r.status !== 'Unknown')
    .map((r) => `${r.property}=${r.status}:${r.value ?? ''}`)
    .sort()
    .join('\x1f');
}

/**
 * Given a list of invariant-record sets that all share the same abelianization,
 * computes a provably valid lower bound on the number of pairwise non-isomorphic
 * groups among them by finding a greedy clique of pairwise-conflicting classes.
 */
function maxPairwiseConflictingCount(
  classInvariantSets: readonly (readonly InvariantRecord[])[]
): number {
  if (classInvariantSets.length <= 1) return classInvariantSets.length;

  // Deduplicate identical invariant signatures (identical sets can never conflict with each other)
  const seenSig = new Set<string>();
  const uniqueSets: (readonly InvariantRecord[])[] = [];
  for (const invs of classInvariantSets) {
    const sig = invariantSetSignature(invs);
    if (!seenSig.has(sig)) {
      seenSig.add(sig);
      uniqueSets.push(invs);
    }
  }

  const n = uniqueSets.length;
  if (n <= 1) return n;

  // Build conflict adjacency matrix: adj[i][j] = true iff classes i and j cannot be isomorphic
  const adj: boolean[][] = Array.from({ length: n }, () =>
    new Array<boolean>(n).fill(false)
  );
  let anyConflict = false;
  let allConflict = true;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (detectInvariantConflicts(uniqueSets[i], uniqueSets[j]).length > 0) {
        adj[i][j] = true;
        adj[j][i] = true;
        anyConflict = true;
      } else {
        allConflict = false;
      }
    }
  }
  if (!anyConflict) return 1;
  if (allConflict) return n;

  // Greedy clique seeded from every vertex (always a sound lower bound!)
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

export interface SampleStatisticsOptions {
  onProgress?: (processed: number, total: number) => void;
  shouldAbort?: () => boolean;
}

/**
 * Computes comprehensive enumeration efficiency bounds [η_min, η_max] and invariant
 * statistics over any sample of standard presentations (first N or range [a, b]).
 */
export async function computeSampleStatistics(
  presentations: readonly StandardPresentation[],
  store: GraphStore,
  enumerationMs = 0,
  options?: SampleStatisticsOptions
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
      knownInfiniteClassCount: 0,
      knownFiniteClassCount: 0,
      unknownFinitenessClassCount: 0,
      infiniteGroupCountMin: 0,
      infiniteGroupCountMax: 0,
      finiteGroupCountMin: 0,
      infiniteShareMin: 0,
      infiniteShareMax: 0,
      infiniteCountIsExact: true,
      infiniteShareIsExact: true,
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

  // Group sampled presentations by their known GraphStore componentId
  const classMembers = new Map<string, string[]>();
  const classInvariants = new Map<string, InvariantRecord[]>();
  const classAbelianization = new Map<string, string>();
  const classFreeRank = new Map<string, number>();

  for (let i = 0; i < presentations.length; i++) {
    if (options?.shouldAbort?.()) {
      throw new Error('Cancelled by user');
    }
    const cp = presentations[i];
    const ab = computeAbelianization(cp);
    abCounts.set(ab.formatted, (abCounts.get(ab.formatted) ?? 0) + 1);
    if (ab.isTrivial) perfectCount++;

    const comp = await store.getComponent(cp.id);
    const cid = comp.componentId;
    let members = classMembers.get(cid);
    if (!members) {
      members = [];
      classMembers.set(cid, members);
      const invs =
        comp.invariants.length > 0 ? comp.invariants : computeDecidableInvariants(cp);
      classInvariants.set(cid, invs);
      classAbelianization.set(cid, ab.formatted);
      classFreeRank.set(cid, ab.freeRank);
    }
    members.push(cp.id);

    if (
      sampleSize > 1000 &&
      (i + 1) % 250 === 0 &&
      (options?.onProgress || options?.shouldAbort)
    ) {
      options.onProgress?.(i + 1, sampleSize);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  const knownClassCount = classMembers.size;

  const countProvablyDistinctClasses = (cids: readonly string[]): number => {
    const byAb = new Map<string, InvariantRecord[][]>();
    for (const cid of cids) {
      const abLabel = classAbelianization.get(cid)!;
      let list = byAb.get(abLabel);
      if (!list) {
        list = [];
        byAb.set(abLabel, list);
      }
      list.push(classInvariants.get(cid)!);
    }
    let total = 0;
    for (const invSets of byAb.values()) {
      total += maxPairwiseConflictingCount(invSets);
    }
    return Math.min(total, cids.length);
  };

  const allClassIds = Array.from(classMembers.keys());
  const provablyDistinctCount = countProvablyDistinctClasses(allClassIds);

  // Classify each known isomorphism class by finiteness status (up to isomorphism)
  const infiniteClassIds: string[] = [];
  const finiteClassIds: string[] = [];
  const unknownFinitenessClassIds: string[] = [];

  for (const cid of allClassIds) {
    const invs = classInvariants.get(cid) ?? [];
    const freeRank = classFreeRank.get(cid) ?? 0;
    const isProvenInfinite =
      freeRank > 0 ||
      invs.some((r) => r.property === 'finite' && r.status === 'ProvenFalse');
    const isProvenFinite =
      !isProvenInfinite &&
      invs.some(
        (r) =>
          (r.property === 'finite' && r.status === 'ProvenTrue') ||
          (r.property === 'trivial' && r.status === 'ProvenTrue')
      );

    if (isProvenInfinite) infiniteClassIds.push(cid);
    else if (isProvenFinite) finiteClassIds.push(cid);
    else unknownFinitenessClassIds.push(cid);
  }

  const knownInfiniteClassCount = infiniteClassIds.length;
  const knownFiniteClassCount = finiteClassIds.length;
  const unknownFinitenessClassCount = unknownFinitenessClassIds.length;

  const infiniteGroupCountMin = countProvablyDistinctClasses(infiniteClassIds);
  const infiniteGroupCountMax =
    knownInfiniteClassCount + unknownFinitenessClassCount;
  const finiteGroupCountMin = countProvablyDistinctClasses(finiteClassIds);

  // Exact sound bounds on the share G_inf / (G_inf + G_fin) up to isomorphism:
  // - Minimum occurs when G_inf is minimal (G_inf_min) and G_fin is maximal (C_fin + C_unk).
  // - Maximum occurs when G_inf is maximal (C_inf + C_unk) and G_fin is minimal (G_fin_min).
  const shareMinDenom =
    infiniteGroupCountMin + knownFiniteClassCount + unknownFinitenessClassCount;
  const shareMaxDenom = infiniteGroupCountMax + finiteGroupCountMin;
  const infiniteShareMin =
    shareMinDenom > 0 ? infiniteGroupCountMin / shareMinDenom : 0;
  const infiniteShareMax =
    shareMaxDenom > 0 ? infiniteGroupCountMax / shareMaxDenom : 0;

  const efficiencyMin = provablyDistinctCount / sampleSize;
  const efficiencyMax = knownClassCount / sampleSize;

  const abelianizationDistribution = Array.from(abCounts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort(
      (a, b) =>
        b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)
    );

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
    knownInfiniteClassCount,
    knownFiniteClassCount,
    unknownFinitenessClassCount,
    infiniteGroupCountMin,
    infiniteGroupCountMax,
    finiteGroupCountMin,
    infiniteShareMin,
    infiniteShareMax,
    infiniteCountIsExact: infiniteGroupCountMin === infiniteGroupCountMax,
    infiniteShareIsExact: Math.abs(infiniteShareMax - infiniteShareMin) < 1e-12,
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
