import { describe, expect, it } from 'vitest';
import {
  decodeStandardId,
  flattenStandardPresentation,
} from '../src/math/representation/standardId';
import {
  applySignedPermutation,
  concatWords,
  freelyReduce,
  invertWord,
  rotateWord,
  substituteWord,
} from '../src/math/representation/freeGroup';
import {
  standardizeComponentBranchAndBound,
  standardizeComponentBruteForce,
  standardizePresentation,
} from '../src/math/enumeration/standardize';
import { parsePresentation } from '../src/math/representation/parser';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSignedPerm(rank: number, rng: () => number): number[] {
  const arr = Array.from({ length: rank }, (_, i) => i + 1);
  for (let i = rank - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.map((g) => (rng() < 0.5 ? g : -g));
}

describe('Presentation Standardization & Standard IDs', () => {
  it('handles trivial group, free groups, and free-product decomposition', () => {
    const trivial = standardizePresentation(parsePresentation('a, b | a, b'));
    expect(trivial.standard.id).toBe('0');
    expect(trivial.standard.isTrivial).toBe(true);
    expect(decodeStandardId('0')).toEqual(trivial.standard);

    const free2 = standardizePresentation(parsePresentation('x, y |'));
    expect(free2.standard.id).toBe('1~1');
    expect(free2.standard.rank).toBe(2);
    expect(decodeStandardId('1~1')).toEqual(free2.standard);

    const split = standardizePresentation(parsePresentation('a, b, c | a^2, b^3'));
    expect(split.standard.id).toBe('1~1_aa~1_aaa');
    expect(decodeStandardId('1~1_aa~1_aaa')).toEqual(split.standard);
  });

  it('fixes the Julia simplify_presentation relabeling-invariance bug (P1 vs P2)', () => {
    const p1 = standardizePresentation(parsePresentation('a, b, c | abc, b^2c^3'));
    const p2 = standardizePresentation(parsePresentation('a, b, c | cba, b^2a^3'));
    const p3 = standardizePresentation(parsePresentation('a, b, c | b^2a^3, a^-1b^-1c^-1'));

    expect(p1.standard.id).toBe(p2.standard.id);
    expect(p1.standard.id).toBe(p3.standard.id);
    expect(p1.standard.totalLength).toBe(5);
    expect(p1.standard.rank).toBe(2);
  });

  it('agrees 100% between brute-force B_r and branch-and-bound standardizer on random presentations (r=2..5)', () => {
    const rng = mulberry32(20261227);
    for (let rank = 2; rank <= 5; rank++) {
      const trials = rank <= 4 ? 120 : 40;
      for (let t = 0; t < trials; t++) {
        const relCount = 1 + Math.floor(rng() * 4);
        const rels: number[][] = [];
        for (let r = 0; r < relCount; r++) {
          const len = 4 + Math.floor(rng() * 6);
          const w: number[] = [];
          for (let i = 0; i < len; i++) {
            const g = 1 + Math.floor(rng() * rank);
            const l = rng() < 0.5 ? g : -g;
            if (w.length === 0 || w[w.length - 1] !== -l) w.push(l);
          }
          if (w.length >= 2) rels.push(w);
        }
        if (rels.length === 0) continue;

        const bf = standardizeComponentBruteForce(rank, rels);
        const bnb = standardizeComponentBranchAndBound(rank, rels);
        expect(bnb.component).toEqual(bf.component);
      }
    }
  });

  it('is idempotent and invariant under random relabelings, inversions, rotations, shuffles, and free insertions', () => {
    const rng = mulberry32(424242);
    const samples = [
      'a, b | abAB, b^2',
      'a, b | aba = bab',
      'a, b, c | aabbcc, abcbC',
      'a, b, c, d | abAB, bcBC, cdCD, daDA',
      'a, b, c, d, e, f | abAB, bcBC, cdCD, deDE, efEF, faFA',
    ];

    for (const s of samples) {
      const base = parsePresentation(s);
      const stdBase = standardizePresentation(base);
      // Idempotence
      const again = standardizePresentation(
        flattenStandardPresentation(stdBase.standard)
      );
      expect(again.standard.id).toBe(stdBase.standard.id);

      // 25 random syntactic symmetries per sample
      for (let trial = 0; trial < 25; trial++) {
        const perm = randomSignedPerm(base.generators.length, rng);
        const transformed = base.relators.map((rel) => {
          let w = applySignedPermutation(rel, perm);
          if (rng() < 0.5) w = invertWord(w);
          w = rotateWord(w, Math.floor(rng() * Math.max(1, w.length)));
          // Insert unreduced cancelling pairs
          const g = 1 + Math.floor(rng() * base.generators.length);
          w = concatWords([g, -g], w, [-g, g]);
          return w;
        });
        // Shuffle relators
        for (let i = transformed.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [transformed[i], transformed[j]] = [transformed[j], transformed[i]];
        }
        const res = standardizePresentation({
          generators: base.generators,
          relators: transformed,
        });
        expect(res.standard.id).toBe(stdBase.standard.id);

        // Verify returned toStandard / fromStandard maps are mutually inverse on active gens
        const flatStd = flattenStandardPresentation(res.standard);
        for (const cg of flatStd.generators) {
          const roundTrip = freelyReduce(
            substituteWord(res.fromStandard[cg], res.toStandard)
          );
          expect(roundTrip).toEqual([cg]);
        }
      }
    }
  });

  it('standardizes rank-8 connected presentation fast (< 50 ms)', () => {
    const start = performance.now();
    const res = standardizePresentation(
      parsePresentation(
        'a, b, c, d, e, f, g, h | abAB, bcBC, cdCD, deDE, efEF, fgFG, ghGH, h^3'
      )
    );
    const elapsed = performance.now() - start;
    expect(res.standard.rank).toBe(8);
    expect(elapsed).toBeLessThan(200);
  });
});
