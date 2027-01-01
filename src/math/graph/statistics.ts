import type { InvariantRecord, StandardPresentation } from '../representation/contracts';
import {
  computeAbelianization,
  computeDecidableInvariants,
  detectInvariantConflicts,
} from '../invariants/invariants';
import type { GraphStore } from '../../storage/graphStore';

export type BubbleBooleanInvariantProperty =
  | 'finite'
  | 'abelian'
  | 'free'
  | 'nilpotent'
  | 'solvable'
  | 'perfect'
  | 'trivial'
  | 'has_finite_index_subgroup';

export const BUBBLE_BOOLEAN_INVARIANTS: readonly BubbleBooleanInvariantProperty[] = [
  'finite',
  'abelian',
  'free',
  'nilpotent',
  'solvable',
  'perfect',
  'trivial',
  'has_finite_index_subgroup',
];

export type InvariantStatusValue = 'ProvenTrue' | 'ProvenFalse' | 'Unknown';

export interface PropertyShareBounds {
  property: BubbleBooleanInvariantProperty;
  knownTrueClassCount: number;
  knownFalseClassCount: number;
  unknownClassCount: number;
  /** Minimum distinct groups (up to ≅) provably satisfying the property. */
  trueGroupCountMin: number;
  /** Maximum distinct groups (up to ≅) that could satisfy the property (C_true + C_unknown). */
  trueGroupCountMax: number;
  /** Minimum distinct groups (up to ≅) provably failing the property. */
  falseGroupCountMin: number;
  /** Maximum distinct groups (up to ≅) that could fail the property (C_false + C_unknown). */
  falseGroupCountMax: number;
  /** Sound lower bound on G_true / (G_true + G_false) up to isomorphism. */
  shareMin: number;
  /** Sound upper bound on G_true / (G_true + G_false) up to isomorphism. */
  shareMax: number;
  countIsExact: boolean;
  shareIsExact: boolean;
}

export interface SampledClassSummary {
  componentId: string;
  standardRepresentativeId: string;
  sampleCount: number;
  abelianization: string;
  finiteness: 'finite' | 'infinite' | 'unknown';
  invariantStatuses: Record<BubbleBooleanInvariantProperty, InvariantStatusValue>;
  /** Exact true-twin equivalence signature (abelianization + all proven invariants). */
  invariantSignature: string;
  sampleMemberIds: string[];
}

export interface PotentialIsomorphismPair {
  sourceComponentId: string;
  targetComponentId: string;
  sourceRepId: string;
  targetRepId: string;
  abelianization: string;
}

/**
 * Exact quotient edge between two distinct true-twin invariant-signature buckets
 * whose proven invariants have zero conflicts. Every class in the source bucket
 * is potentially isomorphic to every class in the target bucket.
 */
export interface TwinCliqueQuotientEdge {
  sourceSignature: string;
  targetSignature: string;
  abelianization: string;
  pairCount: number;
  samplePairs: PotentialIsomorphismPair[];
}

export interface EfficiencyEvolutionPoint {
  /** 0-based inclusive start index within the sampled array. */
  startIndex: number;
  /** 0-based inclusive end index within the sampled array. */
  endIndex: number;
  /** Number of presentations covered by this point (prefix length or slice width). */
  count: number;
  knownClassCount: number;
  provablyDistinctCount: number;
  efficiencyMin: number;
  efficiencyMax: number;
  gap: number;
}

export interface EfficiencyEvolutionSeries {
  /** Cumulative bounds over prefixes [0..k] across the sampled interval. */
  cumulative: EfficiencyEvolutionPoint[];
  /** Local bounds over contiguous bins [lo..hi] partitioning the sampled interval. */
  binned: EfficiencyEvolutionPoint[];
}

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
  /** Sound up-to-isomorphism share bounds for every boolean property in the Bubble View sidebar. */
  propertyShareBounds: Record<BubbleBooleanInvariantProperty, PropertyShareBounds>;
  /** Frequency distribution of abelianizations G/[G,G]. */
  abelianizationDistribution: Array<{ label: string; count: number }>;
  /** Distribution of known isomorphism class sizes inside the sample. */
  classSizeDistribution: Array<{ classSize: number; classCount: number }>;
  /** All known isomorphism classes appearing in the sample, sorted by sampleCount descending. */
  classesInSample: SampledClassSummary[];
  /**
   * Pairs of distinct known isomorphism classes in the sample that have zero
   * conflicting proven invariants (i.e., could potentially be isomorphic).
   * Capped for large samples while preserving all edges among the largest classes.
   */
  potentiallyIsomorphicPairs: PotentialIsomorphismPair[];
  /** Exact total number of potentially isomorphic class pairs in the sample. */
  totalPotentiallyIsomorphicPairs: number;
  /**
   * Lossless quotient edges between distinct true-twin invariant-signature buckets
   * (never truncated by the pairwise pair cap).
   */
  twinCliqueQuotientEdges: TwinCliqueQuotientEdge[];
  /** Largest known equivalence classes found in the sample (size >= 2). */
  mergedClassesInSample: Array<{
    componentId: string;
    membersInSample: string[];
    abelianization: string;
  }>;
  /** Cumulative and local/binned efficiency evolution across the interval. */
  efficiencyEvolution: EfficiencyEvolutionSeries;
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
 * Given deduplicated invariant-record sets that all share the same abelianization,
 * computes a provably valid lower bound on the number of pairwise non-isomorphic
 * groups among them by finding a greedy clique of pairwise-conflicting classes.
 */
function maxPairwiseConflictingCountUnique(
  uniqueSets: readonly (readonly InvariantRecord[])[]
): number {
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
 * Computes comprehensive enumeration efficiency bounds [η_min, η_max], interval
 * evolution series (cumulative & local bins), and invariant statistics over any
 * sample of standard presentations (first N or range [a, b]).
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
    const emptyPropertyShareBounds = {} as Record<
      BubbleBooleanInvariantProperty,
      PropertyShareBounds
    >;
    for (const prop of BUBBLE_BOOLEAN_INVARIANTS) {
      emptyPropertyShareBounds[prop] = {
        property: prop,
        knownTrueClassCount: 0,
        knownFalseClassCount: 0,
        unknownClassCount: 0,
        trueGroupCountMin: 0,
        trueGroupCountMax: 0,
        falseGroupCountMin: 0,
        falseGroupCountMax: 0,
        shareMin: 0,
        shareMax: 0,
        countIsExact: true,
        shareIsExact: true,
      };
    }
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
      propertyShareBounds: emptyPropertyShareBounds,
      abelianizationDistribution: [],
      classSizeDistribution: [],
      classesInSample: [],
      potentiallyIsomorphicPairs: [],
      totalPotentiallyIsomorphicPairs: 0,
      twinCliqueQuotientEdges: [],
      mergedClassesInSample: [],
      efficiencyEvolution: { cumulative: [], binned: [] },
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
  const classRepId = new Map<string, string>();
  const classInvariants = new Map<string, InvariantRecord[]>();
  const classSignature = new Map<string, string>();
  const classAbelianization = new Map<string, string>();
  const classFreeRank = new Map<string, number>();
  const sampleClassIds = new Array<string>(sampleSize);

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
    sampleClassIds[i] = cid;

    let members = classMembers.get(cid);
    if (!members) {
      members = [];
      classMembers.set(cid, members);
      classRepId.set(cid, comp.standardRepresentativeId);
      const invs =
        comp.invariants.length > 0 ? comp.invariants : computeDecidableInvariants(cp);
      classInvariants.set(cid, invs);
      classSignature.set(cid, invariantSetSignature(invs));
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
    const byAb = new Map<string, Map<string, InvariantRecord[]>>();
    for (const cid of cids) {
      const abLabel = classAbelianization.get(cid)!;
      const sig = classSignature.get(cid)!;
      let sigMap = byAb.get(abLabel);
      if (!sigMap) {
        sigMap = new Map();
        byAb.set(abLabel, sigMap);
      }
      if (!sigMap.has(sig)) {
        sigMap.set(sig, classInvariants.get(cid)!);
      }
    }
    let total = 0;
    for (const sigMap of byAb.values()) {
      total += maxPairwiseConflictingCountUnique(Array.from(sigMap.values()));
    }
    return Math.min(total, cids.length);
  };

  const allClassIds = Array.from(classMembers.keys());
  const provablyDistinctCount = countProvablyDistinctClasses(allClassIds);

  // Classify each known isomorphism class by finiteness status (up to isomorphism)
  const infiniteClassIds: string[] = [];
  const finiteClassIds: string[] = [];
  const unknownFinitenessClassIds: string[] = [];
  const classFiniteness = new Map<string, 'finite' | 'infinite' | 'unknown'>();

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

    if (isProvenInfinite) {
      infiniteClassIds.push(cid);
      classFiniteness.set(cid, 'infinite');
    } else if (isProvenFinite) {
      finiteClassIds.push(cid);
      classFiniteness.set(cid, 'finite');
    } else {
      unknownFinitenessClassIds.push(cid);
      classFiniteness.set(cid, 'unknown');
    }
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

  // Sound up-to-isomorphism share bounds for all sidebar boolean properties:
  // For any boolean property P partitioning true groups into G_T and G_F,
  // share(P) = G_T / (G_T + G_F) satisfies:
  //   min = G_T_min / (G_T_min + C_F + C_U)
  //   max = (C_T + C_U) / (C_T + C_U + G_F_min).
  const propertyShareBounds = {} as Record<
    BubbleBooleanInvariantProperty,
    PropertyShareBounds
  >;
  for (const prop of BUBBLE_BOOLEAN_INVARIANTS) {
    if (prop === 'finite') {
      const trueGroupCountMin = finiteGroupCountMin;
      const trueGroupCountMax = knownFiniteClassCount + unknownFinitenessClassCount;
      const falseGroupCountMin = infiniteGroupCountMin;
      const falseGroupCountMax = infiniteGroupCountMax;
      const minDenom =
        trueGroupCountMin + knownInfiniteClassCount + unknownFinitenessClassCount;
      const maxDenom = trueGroupCountMax + falseGroupCountMin;
      const shareMin = minDenom > 0 ? trueGroupCountMin / minDenom : 0;
      const shareMax = maxDenom > 0 ? trueGroupCountMax / maxDenom : 0;
      propertyShareBounds[prop] = {
        property: prop,
        knownTrueClassCount: knownFiniteClassCount,
        knownFalseClassCount: knownInfiniteClassCount,
        unknownClassCount: unknownFinitenessClassCount,
        trueGroupCountMin,
        trueGroupCountMax,
        falseGroupCountMin,
        falseGroupCountMax,
        shareMin,
        shareMax,
        countIsExact: trueGroupCountMin === trueGroupCountMax,
        shareIsExact: Math.abs(shareMax - shareMin) < 1e-12,
      };
      continue;
    }

    const trueIds: string[] = [];
    const falseIds: string[] = [];
    const unknownIds: string[] = [];
    for (const cid of allClassIds) {
      const invs = classInvariants.get(cid) ?? [];
      const rec = invs.find((r) => r.property === prop);
      const status = rec ? rec.status : 'Unknown';
      if (status === 'ProvenTrue') trueIds.push(cid);
      else if (status === 'ProvenFalse') falseIds.push(cid);
      else unknownIds.push(cid);
    }

    const trueGroupCountMin = countProvablyDistinctClasses(trueIds);
    const trueGroupCountMax = trueIds.length + unknownIds.length;
    const falseGroupCountMin = countProvablyDistinctClasses(falseIds);
    const falseGroupCountMax = falseIds.length + unknownIds.length;
    const minDenom = trueGroupCountMin + falseIds.length + unknownIds.length;
    const maxDenom = trueGroupCountMax + falseGroupCountMin;
    const shareMin = minDenom > 0 ? trueGroupCountMin / minDenom : 0;
    const shareMax = maxDenom > 0 ? trueGroupCountMax / maxDenom : 0;

    propertyShareBounds[prop] = {
      property: prop,
      knownTrueClassCount: trueIds.length,
      knownFalseClassCount: falseIds.length,
      unknownClassCount: unknownIds.length,
      trueGroupCountMin,
      trueGroupCountMax,
      falseGroupCountMin,
      falseGroupCountMax,
      shareMin,
      shareMax,
      countIsExact: trueGroupCountMin === trueGroupCountMax,
      shareIsExact: Math.abs(shareMax - shareMin) < 1e-12,
    };
  }

  const efficiencyMin = provablyDistinctCount / sampleSize;
  const efficiencyMax = knownClassCount / sampleSize;

  // --- Efficiency evolution across the interval ---
  // 1) Cumulative series over prefixes [0..k] (up to 40 checkpoints, incrementally cached per abelianization)
  const cumulative: EfficiencyEvolutionPoint[] = [];
  const targetCumPoints = Math.min(sampleSize, 40);
  const checkpointSet = new Set<number>();
  for (let p = 1; p <= targetCumPoints; p++) {
    const k = Math.max(1, Math.round((p * sampleSize) / targetCumPoints));
    checkpointSet.add(k);
  }
  checkpointSet.add(1);
  checkpointSet.add(sampleSize);
  const checkpoints = Array.from(checkpointSet).sort((a, b) => a - b);

  const seenClassSet = new Set<string>();
  const prefixByAb = new Map<string, Map<string, InvariantRecord[]>>();
  const prefixAbCount = new Map<string, number>();
  const dirtyAbs = new Set<string>();
  let runningDistinctTotal = 0;
  let cursor = 0;

  for (const k of checkpoints) {
    while (cursor < k) {
      const cid = sampleClassIds[cursor++];
      if (!seenClassSet.has(cid)) {
        seenClassSet.add(cid);
        const abLabel = classAbelianization.get(cid)!;
        const sig = classSignature.get(cid)!;
        let sigMap = prefixByAb.get(abLabel);
        if (!sigMap) {
          sigMap = new Map();
          prefixByAb.set(abLabel, sigMap);
        }
        if (!sigMap.has(sig)) {
          sigMap.set(sig, classInvariants.get(cid)!);
          dirtyAbs.add(abLabel);
        }
      }
    }
    for (const abLabel of dirtyAbs) {
      const prev = prefixAbCount.get(abLabel) ?? 0;
      const next = maxPairwiseConflictingCountUnique(
        Array.from(prefixByAb.get(abLabel)!.values())
      );
      runningDistinctTotal += next - prev;
      prefixAbCount.set(abLabel, next);
    }
    dirtyAbs.clear();

    const cKnown = seenClassSet.size;
    const pDistinct = Math.min(runningDistinctTotal, cKnown);
    const eMin = pDistinct / k;
    const eMax = cKnown / k;
    cumulative.push({
      startIndex: 0,
      endIndex: k - 1,
      count: k,
      knownClassCount: cKnown,
      provablyDistinctCount: pDistinct,
      efficiencyMin: eMin,
      efficiencyMax: eMax,
      gap: Math.max(0, eMax - eMin),
    });
  }

  // 2) Local/binned series partitioning [0..sampleSize-1] into contiguous slices
  const binned: EfficiencyEvolutionPoint[] = [];
  const binCount =
    sampleSize <= 1 ? 1 : Math.min(24, Math.max(2, Math.ceil(sampleSize / Math.max(1, Math.ceil(sampleSize / 24)))));
  for (let b = 0; b < binCount; b++) {
    const lo = Math.floor((b * sampleSize) / binCount);
    const hi = Math.floor(((b + 1) * sampleSize) / binCount) - 1;
    if (hi < lo) continue;
    const count = hi - lo + 1;
    const sliceClasses = new Set<string>();
    for (let i = lo; i <= hi; i++) {
      sliceClasses.add(sampleClassIds[i]);
    }
    const cids = Array.from(sliceClasses);
    const cKnown = cids.length;
    const pDistinct = countProvablyDistinctClasses(cids);
    const eMin = pDistinct / count;
    const eMax = cKnown / count;
    binned.push({
      startIndex: lo,
      endIndex: hi,
      count,
      knownClassCount: cKnown,
      provablyDistinctCount: pDistinct,
      efficiencyMin: eMin,
      efficiencyMax: eMax,
      gap: Math.max(0, eMax - eMin),
    });
  }

  const abelianizationDistribution = Array.from(abCounts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort(
      (a, b) =>
        b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)
    );

  const sizeHist = new Map<number, number>();
  const classesInSample: SampledClassSummary[] = [];
  const mergedClassesInSample: SampleEfficiencyStats['mergedClassesInSample'] = [];
  for (const [cid, members] of classMembers.entries()) {
    sizeHist.set(members.length, (sizeHist.get(members.length) ?? 0) + 1);
    const abLabel = classAbelianization.get(cid) ?? '?';
    const invs = classInvariants.get(cid) ?? [];
    const finiteness = classFiniteness.get(cid) ?? 'unknown';
    const invariantStatuses = {} as Record<
      BubbleBooleanInvariantProperty,
      InvariantStatusValue
    >;
    for (const prop of BUBBLE_BOOLEAN_INVARIANTS) {
      if (prop === 'finite') {
        invariantStatuses[prop] =
          finiteness === 'finite'
            ? 'ProvenTrue'
            : finiteness === 'infinite'
              ? 'ProvenFalse'
              : 'Unknown';
      } else {
        const rec = invs.find((r) => r.property === prop);
        invariantStatuses[prop] = rec ? rec.status : 'Unknown';
      }
    }
    const fullSig = `${abLabel}\x1e${classSignature.get(cid) ?? ''}`;
    classesInSample.push({
      componentId: cid,
      standardRepresentativeId: classRepId.get(cid) ?? cid,
      sampleCount: members.length,
      abelianization: abLabel,
      finiteness,
      invariantStatuses,
      invariantSignature: fullSig,
      sampleMemberIds: members,
    });
    if (members.length >= 2) {
      mergedClassesInSample.push({
        componentId: cid,
        membersInSample: members,
        abelianization: abLabel,
      });
    }
  }
  classesInSample.sort(
    (a, b) =>
      b.sampleCount - a.sampleCount ||
      (a.componentId < b.componentId ? -1 : a.componentId > b.componentId ? 1 : 0)
  );
  mergedClassesInSample.sort(
    (a, b) => b.membersInSample.length - a.membersInSample.length
  );

  // Compute potentially isomorphic class pairs (distinct known classes with zero
  // invariant conflicts). Group by abelianization and invariant signature so the
  // exact pair count is fast even for large samples.
  const MAX_POTENTIAL_ISO_PAIRS = 5000;
  const MAX_QUOTIENT_EDGE_SAMPLE_PAIRS = 30;
  const potentiallyIsomorphicPairs: PotentialIsomorphismPair[] = [];
  const twinCliqueQuotientEdges: TwinCliqueQuotientEdge[] = [];
  let totalPotentiallyIsomorphicPairs = 0;

  const classesByAb = new Map<string, SampledClassSummary[]>();
  for (const cls of classesInSample) {
    let list = classesByAb.get(cls.abelianization);
    if (!list) {
      list = [];
      classesByAb.set(cls.abelianization, list);
    }
    list.push(cls);
  }

  for (const [abLabel, bucket] of classesByAb.entries()) {
    if (bucket.length < 2) continue;
    // Group bucket by invariant signature to avoid O(bucket^2) conflict checks
    const bySig = new Map<
      string,
      { fullSig: string; invs: InvariantRecord[]; classes: SampledClassSummary[] }
    >();
    for (const cls of bucket) {
      const fullSig = cls.invariantSignature;
      let group = bySig.get(fullSig);
      if (!group) {
        group = {
          fullSig,
          invs: classInvariants.get(cls.componentId) ?? [],
          classes: [],
        };
        bySig.set(fullSig, group);
      }
      group.classes.push(cls);
    }

    const sigGroups = Array.from(bySig.values());
    const pairableSigPairs: Array<[number, number]> = [];
    for (let i = 0; i < sigGroups.length; i++) {
      const k = sigGroups[i].classes.length;
      if (k >= 2) {
        totalPotentiallyIsomorphicPairs += (k * (k - 1)) / 2;
        pairableSigPairs.push([i, i]);
      }
      for (let j = i + 1; j < sigGroups.length; j++) {
        if (detectInvariantConflicts(sigGroups[i].invs, sigGroups[j].invs).length === 0) {
          const pairCount =
            sigGroups[i].classes.length * sigGroups[j].classes.length;
          totalPotentiallyIsomorphicPairs += pairCount;
          pairableSigPairs.push([i, j]);

          const samplePairs: PotentialIsomorphismPair[] = [];
          for (const cA of sigGroups[i].classes) {
            for (const cB of sigGroups[j].classes) {
              samplePairs.push({
                sourceComponentId: cA.componentId,
                targetComponentId: cB.componentId,
                sourceRepId: cA.standardRepresentativeId,
                targetRepId: cB.standardRepresentativeId,
                abelianization: abLabel,
              });
              if (samplePairs.length >= MAX_QUOTIENT_EDGE_SAMPLE_PAIRS) break;
            }
            if (samplePairs.length >= MAX_QUOTIENT_EDGE_SAMPLE_PAIRS) break;
          }
          twinCliqueQuotientEdges.push({
            sourceSignature: sigGroups[i].fullSig,
            targetSignature: sigGroups[j].fullSig,
            abelianization: abLabel,
            pairCount,
            samplePairs,
          });
        }
      }
    }

    // Collect concrete pairs in class-size priority order (bucket is already sorted
    // by sampleCount desc), stopping once MAX_POTENTIAL_ISO_PAIRS is reached.
    if (
      pairableSigPairs.length > 0 &&
      potentiallyIsomorphicPairs.length < MAX_POTENTIAL_ISO_PAIRS
    ) {
      const sigIndexByCid = new Map<string, number>();
      for (let s = 0; s < sigGroups.length; s++) {
        for (const cls of sigGroups[s].classes) {
          sigIndexByCid.set(cls.componentId, s);
        }
      }
      const compatibleSigSet = new Set<string>();
      for (const [a, b] of pairableSigPairs) {
        compatibleSigSet.add(`${a}:${b}`);
        compatibleSigSet.add(`${b}:${a}`);
      }
      for (let i = 0; i < bucket.length; i++) {
        if (potentiallyIsomorphicPairs.length >= MAX_POTENTIAL_ISO_PAIRS) break;
        const cA = bucket[i];
        const sA = sigIndexByCid.get(cA.componentId)!;
        for (let j = i + 1; j < bucket.length; j++) {
          const cB = bucket[j];
          const sB = sigIndexByCid.get(cB.componentId)!;
          if (!compatibleSigSet.has(`${sA}:${sB}`)) continue;
          potentiallyIsomorphicPairs.push({
            sourceComponentId: cA.componentId,
            targetComponentId: cB.componentId,
            sourceRepId: cA.standardRepresentativeId,
            targetRepId: cB.standardRepresentativeId,
            abelianization: abLabel,
          });
          if (potentiallyIsomorphicPairs.length >= MAX_POTENTIAL_ISO_PAIRS) break;
        }
      }
    }
  }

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
    propertyShareBounds,
    abelianizationDistribution,
    classSizeDistribution,
    classesInSample,
    potentiallyIsomorphicPairs,
    totalPotentiallyIsomorphicPairs,
    twinCliqueQuotientEdges,
    mergedClassesInSample,
    efficiencyEvolution: { cumulative, binned },
    timing: {
      enumerationMs,
      analysisMs,
      msPerPresentation: (enumerationMs + analysisMs) / sampleSize,
    },
  };
}
