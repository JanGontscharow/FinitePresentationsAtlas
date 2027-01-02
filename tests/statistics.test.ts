import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeStandardId } from '../src/math/representation/standardId';
import {
  enumeratePartitionSlice,
  generateGlobalEnumeration,
} from '../src/math/enumeration/enumerate';
import {
  formatCertificateProofGroups,
  formatCertificateProofs,
  formatWitnessExpression,
} from '../src/math/isomorphism/formatWitness';
import { computeGlobalBucketOffset } from '../src/workers/workerClient';
import {
  buildFullInvariantRows,
  computeDecidableInvariants,
  detectInvariantConflicts,
  TARGET_INVARIANT_CATALOG,
} from '../src/math/invariants/invariants';
import { getPropertyDoc } from '../src/data/knowledgeCatalog';
import { findOpenIsomorphismTasks } from '../src/math/graph/openTasks';
import {
  BUBBLE_BOOLEAN_INVARIANTS,
  computeSampleStatistics,
} from '../src/math/graph/statistics';
import {
  StaticJsonGraphStore,
  type ConnectionsFileSchema,
} from '../src/storage/staticJsonStore';
import {
  layoutBubblesWithBlob,
  packCirclesFast,
  type GraphBubbleItem,
  type RawBubbleEdge,
} from '../src/components/ClassBubbleChart';
import type { SampledClassSummary } from '../src/math/graph/statistics';

describe('Witness Formatting, Invariant Catalog & Efficiency Bounds', () => {
  it('formats conjugate-product witnesses as readable mathematical expressions', () => {
    const relators = [[1, 2, -1, -2], [2, 2]];
    expect(formatWitnessExpression([], relators, 's', 'case')).toBe('1');
    expect(
      formatWitnessExpression(
        [
          { conjugator: [1], relatorIndex: 0, sign: 1 },
          { conjugator: [2, 1], relatorIndex: 1, sign: -1 },
        ],
        relators,
        's',
        'case',
        false
      )
    ).toBe('(a)s₁(A) · (ba)s₂⁻¹(AB)');

    expect(
      formatWitnessExpression(
        [{ conjugator: [1], relatorIndex: 0, sign: 1 }],
        relators,
        's',
        'inverse',
        true
      )
    ).toBe('(a)(aba⁻¹b⁻¹)(a⁻¹)');

    const cert = {
      id: 'z2_auto',
      sourceId: '2_abAB',
      targetId: '2_abAB',
      phi: { 1: [1, 2], 2: [2] },
      psi: { 1: [1, -2], 2: [2] },
      witnesses: {
        phiRelatorWitnesses: [[{ conjugator: [], relatorIndex: 0, sign: 1 }]],
        psiRelatorWitnesses: [[{ conjugator: [], relatorIndex: 0, sign: 1 }]],
        psiPhiIdentityWitnesses: [[], []],
        phiPsiIdentityWitnesses: [[], []],
      },
      verifiedBy: 'test',
      createdAt: '2026-12-27T00:00:00Z',
    };
    const formatted = formatCertificateProofs(cert, 'case');
    expect(formatted.length).toBe(6);
    expect(formatted[0].lhsExpr).toBe('Φ(r₁)');
    expect(formatted[0].witnessExpr).toBe('s₁');

    const groups = formatCertificateProofGroups(cert, 'case');
    expect(groups.map((g) => g.kind)).toEqual([
      'phi_relators',
      'psi_relators',
      'psi_phi_id',
      'phi_psi_id',
    ]);
    expect(groups[0].rows[0].testedLabel).toBe('Relator r₁');
    expect(groups[0].rows[0].testedExpr).toBe('abAB');
    expect(groups[0].rows[0].inlineLhsExpr).toBe('Φ(abAB)');
    expect(groups[2].rows.map((r) => r.testedLabel)).toEqual([
      'Generator a',
      'Generator b',
    ]);
  });

  it('computes exact global bucket offsets matching global enumeration and falls back on deep jumps', async () => {
    const globalIds: string[] = [];
    for (const comp of generateGlobalEnumeration(2)) {
      globalIds.push(comp.id);
      if (globalIds.length >= 250) break;
    }

    const offStart = await computeGlobalBucketOffset({
      totalLength: 2,
      rank: 1,
      partition: [2],
    });
    expect(offStart.globalOffset).toBe(0);

    const offL4R2 = await computeGlobalBucketOffset({
      totalLength: 4,
      rank: 2,
      partition: [4],
    });
    expect(offL4R2.globalOffset).toBe(3);
    expect(globalIds[offL4R2.globalOffset!]).toBe(
      enumeratePartitionSlice({ maxgen: 2, partition: [4] }, 0, 1).items[0].id
    );

    const offL6R2 = await computeGlobalBucketOffset({
      totalLength: 6,
      rank: 2,
      partition: [6],
    });
    expect(offL6R2.globalOffset).not.toBeNull();
    expect(globalIds[offL6R2.globalOffset!]).toBe(
      enumeratePartitionSlice({ maxgen: 2, partition: [6] }, 0, 1).items[0].id
    );

    const offDeep = await computeGlobalBucketOffset({
      totalLength: 12,
      rank: 3,
      partition: [12],
    });
    expect(offDeep.globalOffset).toBeNull();
  });

  it('splits known vs unknown and structural vs combinatorial invariants cleanly', () => {
    const z2 = decodeStandardId('2_abAB');
    const decidable = computeDecidableInvariants(z2);
    const { known, unknown, structural, combinatorial } =
      buildFullInvariantRows(decidable);

    expect(known.some((r) => r.record.property === 'abelianization')).toBe(true);
    expect(known.some((r) => r.record.property === 'finite' && r.record.status === 'ProvenFalse')).toBe(true);
    expect(unknown.some((r) => r.record.property === 'nilpotent')).toBe(true);
    expect(unknown.some((r) => r.record.property === 'abelian')).toBe(true);

    // Structural properties appear first; combinatorial invariants (including abelianization) are grouped separately
    expect(structural.slice(0, 4).map((r) => r.catalog.property)).toEqual([
      'finite',
      'abelian',
      'free',
      'trivial',
    ]);
    expect(structural.some((r) => r.catalog.property === 'hyperbolic')).toBe(true);
    expect(structural.some((r) => r.catalog.property === 'cat0')).toBe(true);
    expect(structural.some((r) => r.catalog.property === 'residually_finite')).toBe(true);
    expect(combinatorial[0].catalog.property).toBe('abelianization');
    expect(combinatorial.every((r) => r.catalog.category === 'combinatorial')).toBe(true);

    // Every catalog property has matching docs in knowledgeCatalog
    for (const entry of TARGET_INVARIANT_CATALOG) {
      const doc = getPropertyDoc(entry.property);
      expect(doc, `Missing PropertyDoc for ${entry.property}`).toBeDefined();
      expect(doc?.category).toBe(entry.category);
      expect(doc?.decidability).toBe(entry.decidability);
    }
  });

  it('computes sound lower and upper enumeration efficiency bounds [η_min, η_max]', async () => {
    const slice = enumeratePartitionSlice({ maxgen: 2, partition: [6] }, 0, 17);
    const store = new StaticJsonGraphStore({
      initialData: { schemaVersion: 1, edges: [] },
      enableLocalStorage: false,
    });

    const stats = await computeSampleStatistics(slice.items, store, 5);
    expect(stats.sampleSize).toBe(17);
    expect(stats.knownClassCount).toBe(17);
    expect(stats.provablyDistinctCount).toBeGreaterThanOrEqual(5);
    expect(stats.provablyDistinctCount).toBeLessThanOrEqual(stats.knownClassCount);
    expect(stats.efficiencyMin).toBeCloseTo(stats.provablyDistinctCount / 17);
    expect(stats.efficiencyMax).toBeCloseTo(1);
    expect(stats.isExact).toBe(false);
  });

  it('lists presentation IDs matching propagated proven invariants', async () => {
    const store = new StaticJsonGraphStore({
      initialData: {
        schemaVersion: 1,
        edges: [],
        invariants: {
          '2_abAB': [{ property: 'abelian', status: 'ProvenTrue', value: 'Z^2' }],
        },
      },
      enableLocalStorage: false,
    });
    await store.load();
    expect(store.listIdsWithProvenInvariant('abelian', 'ProvenTrue')).toContain('2_abAB');
    expect(store.listIdsWithProvenInvariant('trivial', 'ProvenTrue')).toContain('0');
  });

  it('computes lower and upper bounds for infinite groups up to isomorphism', async () => {
    // 1_aa (rank 1 cyclic Z/2Z -> provably finite class, Ab = Z/2Z)
    // 2_abAB (Z^2 -> provably infinite class, Ab = Z^2)
    // 2_abaBAB (B_3 -> provably infinite class, Ab = Z)
    // 2_aaabb (also B_3 -> provably infinite class, isomorphic to 2_abaBAB so indistinguishable by any invariant!)
    // 2_abab_aa_bb (marked finite in store, Ab = Z/2Z x Z/2Z -> distinct finite class from 1_aa)
    // 2_abaB_aaa_bbb (unknown finiteness without stored proof)
    const items = [
      decodeStandardId('1_aa'),
      decodeStandardId('2_abAB'),
      decodeStandardId('2_abaBAB'),
      decodeStandardId('2_aaabb'),
      decodeStandardId('2_abab_aa_bb'),
      decodeStandardId('2_abaB_aaa_bbb'),
    ];
    const store = new StaticJsonGraphStore({
      initialData: {
        schemaVersion: 1,
        edges: [],
        invariants: {
          '2_abab_aa_bb': [{ property: 'finite', status: 'ProvenTrue', value: '4' }],
        },
      },
      enableLocalStorage: false,
    });

    const stats = await computeSampleStatistics(items, store, 1);
    expect(stats.sampleSize).toBe(6);
    expect(stats.knownInfiniteClassCount).toBe(3); // 2_abAB, 2_abaBAB, 2_aaabb
    expect(stats.knownFiniteClassCount).toBe(2); // 1_aa, 2_abab_aa_bb
    expect(stats.unknownFinitenessClassCount).toBe(1); // 2_abaB_aaa_bbb

    // Up to isomorphism: 2_abaBAB and 2_aaabb are unlinked presentations of B_3, so only 2 are provably distinct infinite!
    expect(stats.infiniteGroupCountMin).toBe(2);
    expect(stats.infiniteGroupCountMax).toBe(4); // 3 known infinite + 1 unknown
    expect(stats.finiteGroupCountMin).toBe(2); // Z/2Z vs Z/2Z x Z/2Z

    // Share bounds: min = 2 / (2 + 2 + 1) = 2/5, max = 4 / (4 + 2) = 4/6
    expect(stats.infiniteShareMin).toBeCloseTo(2 / 5);
    expect(stats.infiniteShareMax).toBeCloseTo(4 / 6);
    expect(stats.infiniteCountIsExact).toBe(false);
    expect(stats.infiniteShareIsExact).toBe(false);

    // Generalized propertyShareBounds: finite is exact complement of infinite, and every property satisfies 0 <= min <= max <= 1
    const finBounds = stats.propertyShareBounds.finite;
    expect(finBounds.trueGroupCountMin).toBe(2);
    expect(finBounds.trueGroupCountMax).toBe(3); // 2 finite + 1 unknown
    expect(finBounds.falseGroupCountMin).toBe(2);
    expect(finBounds.falseGroupCountMax).toBe(4);
    expect(finBounds.shareMin).toBeCloseTo(1 - stats.infiniteShareMax);
    expect(finBounds.shareMax).toBeCloseTo(1 - stats.infiniteShareMin);
    for (const prop of BUBBLE_BOOLEAN_INVARIANTS) {
      const b = stats.propertyShareBounds[prop];
      expect(b.property).toBe(prop);
      expect(b.knownTrueClassCount + b.knownFalseClassCount + b.unknownClassCount).toBe(
        stats.knownClassCount
      );
      expect(b.trueGroupCountMin).toBeLessThanOrEqual(b.trueGroupCountMax);
      expect(b.falseGroupCountMin).toBeLessThanOrEqual(b.falseGroupCountMax);
      expect(b.shareMin).toBeGreaterThanOrEqual(0);
      expect(b.shareMin).toBeLessThanOrEqual(b.shareMax + 1e-12);
      expect(b.shareMax).toBeLessThanOrEqual(1 + 1e-12);
    }

    // Bubble metadata & efficiency evolution series
    expect(stats.classesInSample.length).toBe(6);
    expect(stats.classesInSample.every((c) => c.sampleCount === 1)).toBe(true);

    const cum = stats.efficiencyEvolution.cumulative;
    expect(cum.length).toBeGreaterThanOrEqual(2);
    const lastCum = cum[cum.length - 1];
    expect(lastCum.count).toBe(stats.sampleSize);
    expect(lastCum.efficiencyMin).toBeCloseTo(stats.efficiencyMin);
    expect(lastCum.efficiencyMax).toBeCloseTo(stats.efficiencyMax);
    for (const pt of cum) {
      expect(pt.efficiencyMin).toBeGreaterThanOrEqual(0);
      expect(pt.efficiencyMin).toBeLessThanOrEqual(pt.efficiencyMax + 1e-12);
      expect(pt.efficiencyMax).toBeLessThanOrEqual(1 + 1e-12);
    }

    const binned = stats.efficiencyEvolution.binned;
    expect(binned.length).toBeGreaterThanOrEqual(2);
    const totalBinnedCount = binned.reduce((s, b) => s + b.count, 0);
    expect(totalBinnedCount).toBe(stats.sampleSize);
    for (const pt of binned) {
      expect(pt.efficiencyMin).toBeLessThanOrEqual(pt.efficiencyMax + 1e-12);
    }

    // Per-class invariantStatuses and potentially isomorphic pairs
    const byRep = new Map(
      stats.classesInSample.map((c) => [c.standardRepresentativeId, c])
    );
    for (const cls of stats.classesInSample) {
      for (const prop of BUBBLE_BOOLEAN_INVARIANTS) {
        expect(['ProvenTrue', 'ProvenFalse', 'Unknown']).toContain(
          cls.invariantStatuses[prop]
        );
      }
    }
    expect(byRep.get('1_aa')!.invariantStatuses.finite).toBe('ProvenTrue');
    expect(byRep.get('1_aa')!.invariantStatuses.abelian).toBe('ProvenTrue');
    expect(byRep.get('2_abAB')!.invariantStatuses.finite).toBe('ProvenFalse');
    expect(byRep.get('2_abaBAB')!.invariantStatuses.abelian).toBe('ProvenFalse');

    // Unlinked B_3 presentations (2_abaBAB and 2_aaabb) must appear as potentially isomorphic
    expect(stats.totalPotentiallyIsomorphicPairs).toBeGreaterThanOrEqual(1);
    const hasB3Pair = stats.potentiallyIsomorphicPairs.some(
      (p) =>
        (p.sourceRepId === '2_abaBAB' && p.targetRepId === '2_aaabb') ||
        (p.sourceRepId === '2_aaabb' && p.targetRepId === '2_abaBAB')
    );
    expect(hasB3Pair).toBe(true);
    // Confirmed-distinct pair (1_aa vs 2_abAB) must NOT appear
    const hasDistinctPair = stats.potentiallyIsomorphicPairs.some(
      (p) =>
        (p.sourceRepId === '1_aa' && p.targetRepId === '2_abAB') ||
        (p.sourceRepId === '2_abAB' && p.targetRepId === '1_aa')
    );
    expect(hasDistinctPair).toBe(false);
  });

  it('finds only strictly unknown-status pairs in findOpenIsomorphismTasks', async () => {
    const emptyStore = new StaticJsonGraphStore({
      initialData: { schemaVersion: 1, edges: [] },
      enableLocalStorage: false,
    });

    const res = await findOpenIsomorphismTasks(emptyStore, {
      totalLength: 6,
      maxPresentations: 100,
      maxPairs: 15,
      timeoutMs: 3000,
    });

    expect(res.tasks.length).toBeGreaterThan(0);
    expect(res.tasks.length).toBeLessThanOrEqual(15);

    const seenPairKeys = new Set<string>();
    for (const task of res.tasks) {
      expect(task.sourceComponentId).not.toBe(task.targetComponentId);
      const key =
        task.sourceComponentId < task.targetComponentId
          ? `${task.sourceComponentId}||${task.targetComponentId}`
          : `${task.targetComponentId}||${task.sourceComponentId}`;
      expect(seenPairKeys.has(key)).toBe(false);
      seenPairKeys.add(key);

      const compA = await emptyStore.getComponent(task.sourceId);
      const compB = await emptyStore.getComponent(task.targetId);
      expect(compA.componentId).not.toBe(compB.componentId);
      const conflicts = detectInvariantConflicts(
        compA.invariants,
        compB.invariants
      );
      expect(conflicts).toHaveLength(0);
    }

    // Verify against real connections.json at length 8 (known open pair 3_aabAbcbC vs 3_aabAbcBC)
    const raw = JSON.parse(
      readFileSync('public/data/connections.json', 'utf8')
    ) as ConnectionsFileSchema;
    const realStore = new StaticJsonGraphStore({
      initialData: raw,
      enableLocalStorage: false,
    });
    const realRes = await findOpenIsomorphismTasks(realStore, {
      totalLength: 8,
      maxPresentations: 1000,
      maxPairs: 20,
      timeoutMs: 4000,
    });
    expect(realRes.tasks.length).toBeGreaterThanOrEqual(1);
    for (const task of realRes.tasks) {
      const compA = await realStore.getComponent(task.sourceId);
      const compB = await realStore.getComponent(task.targetId);
      expect(compA.componentId).not.toBe(compB.componentId);
      expect(
        detectInvariantConflicts(compA.invariants, compB.invariants)
      ).toHaveLength(0);
    }
  });

  it('conserves exact open-pair counts across true-twin cliques and quotient edges', async () => {
    const emptyStore = new StaticJsonGraphStore({
      initialData: { schemaVersion: 1, edges: [] },
      enableLocalStorage: false,
    });

    // Enumerate a small length-6 slice with both true-twin cliques and cross-signature edges
    const slice = enumeratePartitionSlice({ maxgen: 2, partition: [6] }, 0, 80);
    const stats = await computeSampleStatistics(slice.items, emptyStore);

    const bySig = new Map<string, number>();
    for (const cls of stats.classesInSample) {
      expect(cls.invariantSignature.length).toBeGreaterThan(0);
      bySig.set(cls.invariantSignature, (bySig.get(cls.invariantSignature) ?? 0) + 1);
    }

    let internalCliquePairs = 0;
    for (const k of bySig.values()) {
      internalCliquePairs += (k * (k - 1)) / 2;
    }

    let crossQuotientPairs = 0;
    for (const edge of stats.twinCliqueQuotientEdges) {
      expect(edge.sourceSignature).not.toBe(edge.targetSignature);
      const countA = bySig.get(edge.sourceSignature) ?? 0;
      const countB = bySig.get(edge.targetSignature) ?? 0;
      expect(edge.pairCount).toBe(countA * countB);
      expect(edge.samplePairs.length).toBeGreaterThan(0);
      crossQuotientPairs += edge.pairCount;
    }

    expect(internalCliquePairs + crossQuotientPairs).toBe(
      stats.totalPotentiallyIsomorphicPairs
    );
  });

  it('packs circles with zero overlaps across varied radii and places zones strictly left-to-right', () => {
    const makeSingle = (id: string, radius: number): GraphBubbleItem => {
      const cls: SampledClassSummary = {
        componentId: id,
        standardRepresentativeId: id,
        sampleCount: Math.round(radius),
        abelianization: 'Z',
        finiteness: 'infinite',
        invariantStatuses: {
          finite: 'ProvenFalse',
          abelian: 'Unknown',
          free: 'Unknown',
          nilpotent: 'Unknown',
          solvable: 'Unknown',
          perfect: 'ProvenFalse',
          trivial: 'ProvenFalse',
          has_finite_index_subgroup: 'ProvenTrue',
        },
        invariantSignature: `sig:${id}`,
      };
      return {
        kind: 'single',
        key: `single:${id}`,
        signature: `sig:${id}`,
        radius,
        cls,
        totalPresentations: cls.sampleCount,
        classCount: 1,
      };
    };

    const makeClique = (id: string, radius: number, count: number): GraphBubbleItem => {
      const rep = (makeSingle(id, radius) as Extract<GraphBubbleItem, { kind: 'single' }>).cls;
      return {
        kind: 'clique',
        key: `clique:${id}`,
        signature: `sig:${id}`,
        radius,
        abelianization: 'Z',
        classCount: count,
        totalPresentations: count,
        internalPairCount: (count * (count - 1)) / 2,
        representativeClass: rep,
        classes: [rep],
      };
    };

    // 1. Verify packCirclesFast produces zero overlaps on 1..200 skewed circles
    for (const count of [1, 2, 3, 12, 48, 200]) {
      const pad = 12;
      const items = Array.from({ length: count }, (_, i) => {
        const r = i === 0 ? 44 : i < 5 ? 34 - i * 3 : 12 + ((i * 7) % 15);
        return makeSingle(`p${i}`, r);
      });
      const packed = packCirclesFast(items, pad);
      expect(packed.placed).toHaveLength(count);
      for (let i = 0; i < packed.placed.length; i++) {
        for (let j = i + 1; j < packed.placed.length; j++) {
          const a = packed.placed[i];
          const b = packed.placed[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          const minRequired = a.item.radius + b.item.radius + pad - 0.05;
          expect(dist).toBeGreaterThanOrEqual(minRequired);
        }
      }
    }

    // 2. Verify horizontal 4-column ordering: Blob < Connected < Cliques < Isolated, with zero overlaps
    const connNodes = [
      makeSingle('c0', 18),
      makeSingle('c1', 16),
      makeSingle('c2', 15),
      makeSingle('c3', 14),
      makeSingle('c4', 17),
    ];
    const cliqueNodes = [
      makeClique('q0', 30, 12),
      makeClique('q1', 24, 6),
      makeClique('q2', 22, 4),
    ];
    const isolatedNodes = Array.from({ length: 30 }, (_, i) =>
      makeSingle(`iso${i}`, i < 3 ? 40 - i * 6 : 12 + (i % 10))
    );

    const edges: RawBubbleEdge[] = [
      {
        key: 'blob||single:c0',
        sourceBubbleKey: 'blob',
        targetBubbleKey: 'single:c0',
        isDirectSinglePair: false,
        pairCount: 3,
        pairs: [],
      },
      {
        key: 'single:c1||single:c2',
        sourceBubbleKey: 'single:c1',
        targetBubbleKey: 'single:c2',
        isDirectSinglePair: true,
        pairCount: 1,
        pairs: [],
      },
      {
        key: 'single:c3||single:c4',
        sourceBubbleKey: 'single:c3',
        targetBubbleKey: 'single:c4',
        isDirectSinglePair: true,
        pairCount: 1,
        pairs: [],
      },
      {
        key: 'blob||single:c3',
        sourceBubbleKey: 'blob',
        targetBubbleKey: 'single:c3',
        isDirectSinglePair: false,
        pairCount: 2,
        pairs: [],
      },
    ];

    const res = layoutBubblesWithBlob(
      [...connNodes, ...cliqueNodes, ...isolatedNodes],
      edges,
      true,
      2.4
    );

    expect(res.blobGeom).not.toBeNull();
    expect(res.arrangement).toBe('strip');
    expect(res.separators).toHaveLength(3);
    const bg = res.blobGeom!;

    // Verify strict 4-zone assignment: bridge component (c3, c4) linked to blob stays in 'tail'
    expect(res.nodeZoneMap.get('single:c0')).toBe('tail');
    expect(res.nodeZoneMap.get('single:c3')).toBe('tail');
    expect(res.nodeZoneMap.get('single:c4')).toBe('tail');
    expect(res.nodeZoneMap.get('single:c1')).toBe('connected');
    expect(res.nodeZoneMap.get('single:c2')).toBe('connected');
    expect(res.nodeZoneMap.get('clique:q0')).toBe('cliques');
    expect(res.nodeZoneMap.get('single:iso0')).toBe('isolated');

    // Zero pairwise overlaps across ALL placed nodes
    for (let i = 0; i < res.placed.length; i++) {
      for (let j = i + 1; j < res.placed.length; j++) {
        const a = res.placed[i];
        const b = res.placed[j];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        expect(dist).toBeGreaterThanOrEqual(a.item.radius + b.item.radius + 4);
      }
    }

    const byKey = new Map(res.placed.map((p) => [p.item.key, p]));
    const blobMaxX = bg.cx + bg.rx;
    const connMinX = Math.min(...connNodes.map((n) => byKey.get(n.key)!.x - n.radius));
    const connMaxX = Math.max(...connNodes.map((n) => byKey.get(n.key)!.x + n.radius));
    const cliqueMinX = Math.min(...cliqueNodes.map((n) => byKey.get(n.key)!.x - n.radius));
    const cliqueMaxX = Math.max(...cliqueNodes.map((n) => byKey.get(n.key)!.x + n.radius));
    const isoMinX = Math.min(...isolatedNodes.map((n) => byKey.get(n.key)!.x - n.radius));

    expect(blobMaxX).toBeLessThan(connMinX);
    expect(connMaxX).toBeLessThan(cliqueMinX);
    expect(cliqueMaxX).toBeLessThan(isoMinX);

    // 3. Verify adaptive switch to 2x2 grid on narrow/square container aspect ratio, zero overlaps, bubbles inside cells
    const narrowRes = layoutBubblesWithBlob(
      [...connNodes, ...cliqueNodes, ...isolatedNodes],
      edges,
      true,
      1.0
    );
    expect(narrowRes.arrangement).toBe('grid');
    expect(narrowRes.separators).toHaveLength(2);
    expect(narrowRes.zoneCells).toHaveLength(4);

    const cellById = new Map(narrowRes.zoneCells.map((c) => [c.id, c]));
    for (const pb of narrowRes.placed) {
      const zId = narrowRes.nodeZoneMap.get(pb.item.key)!;
      const cell = cellById.get(zId)!;
      expect(pb.x - pb.item.radius).toBeGreaterThanOrEqual(cell.x - 0.5);
      expect(pb.x + pb.item.radius).toBeLessThanOrEqual(cell.x + cell.w + 0.5);
      expect(pb.y - pb.item.radius).toBeGreaterThanOrEqual(cell.y - 0.5);
      expect(pb.y + pb.item.radius).toBeLessThanOrEqual(cell.y + cell.h + 0.5);
    }
    for (let i = 0; i < narrowRes.placed.length; i++) {
      for (let j = i + 1; j < narrowRes.placed.length; j++) {
        const a = narrowRes.placed[i];
        const b = narrowRes.placed[j];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(
          a.item.radius + b.item.radius + 4
        );
      }
    }
  });
});
