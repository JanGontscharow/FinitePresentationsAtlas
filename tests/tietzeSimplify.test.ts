import { describe, expect, it } from 'vitest';
import { autoProveIsomorphism } from '../src/math/isomorphism/autoProver';
import { decodeStandardId } from '../src/math/representation/standardId';
import {
  comparePresentationSimplicity,
  findTietzeSubwordSwaps,
  havasReduceRelators,
  simplifyWithTietze,
} from '../src/math/isomorphism/tietzeSimplify';

describe('Havas & Nielsen/Tietze Simplification Utility', () => {
  it('reduces multi-relator pairs via Havas substring search', () => {
    // <a | a^4, a^2> -> <a | a^2>
    const c2 = havasReduceRelators([
      [1, 1, 1, 1],
      [1, 1],
    ]);
    expect(c2.changed).toBe(true);
    expect(c2.relators).toEqual([[1, 1]]);

    // <a | a^3, a^2> -> <a | a>
    const triv = havasReduceRelators([
      [1, 1, 1],
      [1, 1],
    ]);
    expect(triv.changed).toBe(true);
    expect(triv.relators).toEqual([[1]]);
  });

  it('simplifies classic presentations and produces verifiable isomorphism certificates', () => {
    const cases: Array<[string, string]> = [
      ['1_aaa_aa', '0'],
      ['1_aaaa_aa', '1_aa'],
      ['2_abab', '1~1_aa'],
      ['2_aabAb', '2_aaabb'],
      ['3_aabcbC', '3_aabbcc'],
      ['3_aababcc', '1~1'],
      ['3_abaB_acAC', '3_abaB_acaC'],
      ['4_aabbcdcd', '1~3_aabbcc'],
    ];

    for (const [srcId, expectedTargetId] of cases) {
      const src = decodeStandardId(srcId);
      const res = simplifyWithTietze(src, {
        maxStates: 80,
        maxLengthIncrease: 0,
        maxDepth: 6,
      });
      expect(res.improved, `${srcId} should simplify`).toBe(true);
      expect(res.best.id, `${srcId} -> ${expectedTargetId}`).toBe(expectedTargetId);

      const proved = autoProveIsomorphism(src, res.best, res.phi, res.psi, {
        timeoutMs: 3000,
        maxRules: 3000,
      });
      expect(proved.valid, `Auto-prove failed for ${srcId} -> ${res.best.id}: ${proved.error}`).toBe(
        true
      );
    }
  });

  it('handles trivial, free, and already-minimal presentations cleanly', () => {
    for (const id of ['0', '1', '1~1', '2_abAB']) {
      const cp = decodeStandardId(id);
      const res = simplifyWithTietze(cp, { maxStates: 30 });
      expect(res.best.id).toBe(id);
      expect(res.improved).toBe(false);
    }
  });

  it('discovers and verifies non-Nielsen T3/T4 subword-swap isomorphisms', () => {
    const swapPairs: Array<[string, string]> = [
      ['2_aaaaabb', '2_aaabbaabb'],
      ['2_aaaabaBB', '2_aabaabbaB'],
      ['2_aaaabABB', '2_aabaabbAB'],
      ['2_aaabaaB', '2_aabaBabaB'],
    ];

    for (const [srcId, expectedNeighborId] of swapPairs) {
      const src = decodeStandardId(srcId);
      const swaps = findTietzeSubwordSwaps(src, {
        maxSubwordLength: 4,
        maxLengthIncrease: 2,
      });
      const hit = swaps.get(expectedNeighborId);
      expect(hit, `Expected subword swap ${srcId} -> ${expectedNeighborId}`).toBeDefined();

      const proved = autoProveIsomorphism(src, hit!.standard, hit!.phi, hit!.psi, {
        timeoutMs: 3000,
        maxRules: 4000,
      });
      expect(
        proved.valid,
        `Subword swap certificate failed for ${srcId} -> ${expectedNeighborId}: ${proved.error}`
      ).toBe(true);
    }
  });

  it('uses deterministic locale-independent LenLex ordering when tie-breaking equal-complexity presentations', () => {
    const pos = decodeStandardId('2_aababb');
    const neg = decodeStandardId('2_aabABB');
    // Positive letter 'a' (+1) < inverse 'A' (-1) in deterministic LenLex order
    expect(comparePresentationSimplicity(pos, neg)).toBeLessThan(0);
    expect(comparePresentationSimplicity(neg, pos)).toBeGreaterThan(0);
    expect(comparePresentationSimplicity(pos, pos)).toBe(0);
  });
});
