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
} from '../src/math/invariants/invariants';
import { computeSampleStatistics } from '../src/math/graph/statistics';
import { StaticJsonGraphStore } from '../src/storage/staticJsonStore';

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

  it('splits known vs unknown invariants cleanly for Entry Page toggle', () => {
    const z2 = decodeStandardId('2_abAB');
    const decidable = computeDecidableInvariants(z2);
    const { known, unknown } = buildFullInvariantRows(decidable);

    expect(known.some((r) => r.record.property === 'abelianization')).toBe(true);
    expect(known.some((r) => r.record.property === 'finite' && r.record.status === 'ProvenFalse')).toBe(true);
    expect(unknown.some((r) => r.record.property === 'nilpotent')).toBe(true);
    expect(unknown.some((r) => r.record.property === 'abelian')).toBe(true);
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
  });
});
