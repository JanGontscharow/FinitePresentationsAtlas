import { describe, expect, it } from 'vitest';
import { decodeCanonicalId } from '../src/math/canonicalId';
import { enumeratePartitionSlice } from '../src/math/enumerate';
import {
  formatCertificateProofs,
  formatWitnessExpression,
} from '../src/math/formatWitness';
import {
  buildFullInvariantRows,
  computeDecidableInvariants,
} from '../src/math/invariants';
import { computeSampleStatistics } from '../src/math/statistics';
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
  });

  it('splits known vs unknown invariants cleanly for Entry Page toggle', () => {
    const z2 = decodeCanonicalId('2_abAB');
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
});
