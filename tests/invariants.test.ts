import { describe, expect, it } from 'vitest';
import {
  computeAbelianization,
  computeDecidableInvariants,
  detectInvariantConflicts,
} from '../src/math/invariants/invariants';
import { standardizePresentation } from '../src/math/enumeration/standardize';
import { parsePresentation } from '../src/math/representation/parser';
import { StaticJsonGraphStore } from '../src/storage/staticJsonStore';

describe('Decidable Invariants (Smith Normal Form Abelianization & Conflict Guard)', () => {
  it('computes exact abelianizations for standard groups', () => {
    const ab = (s: string) =>
      computeAbelianization(standardizePresentation(parsePresentation(s)).standard);

    expect(ab('|').formatted).toBe('0');
    expect(ab('a |').formatted).toBe('Z');
    expect(ab('a, b | abAB').formatted).toBe('Z^2');
    expect(ab('r, s | r^3, s^2, srsr').formatted).toBe('Z/2Z'); // S3
    expect(ab('i, j | i^4, i^2J^2, jiJi').formatted).toBe('Z/2Z x Z/2Z'); // Q8
    expect(ab('a, b | aba = bab').formatted).toBe('Z'); // B3
    expect(ab('x, y | x^2, y^3, xyXY').formatted).toBe('Z/6Z'); // C6
    expect(ab('a, b, c | a^2, b^3').formatted).toBe('Z x Z/6Z'); // Z * C2 * C3 -> Z x Z/6Z!
    // Binary icosahedral / A5 presentation: perfect group (abelianization = 0)
    expect(ab('a, b | a^2, b^3, (ab)^5').formatted).toBe('0');
    expect(ab('a, b | a^2, b^3, (ab)^5').isTrivial).toBe(true);
  });

  it('detects conflicts between non-isomorphic presentations', () => {
    const s3 = standardizePresentation(parsePresentation('r, s | r^3, s^2, srsr')).standard;
    const z2 = standardizePresentation(parsePresentation('a, b | abAB')).standard;
    const invS3 = computeDecidableInvariants(s3);
    const invZ2 = computeDecidableInvariants(z2);

    const conflicts = detectInvariantConflicts(invS3, invZ2);
    expect(conflicts.some((c) => c.property === 'abelianization')).toBe(true);
  });

  it('reports zero conflicts for isomorphic presentations', () => {
    const b3a = standardizePresentation(parsePresentation('a, b | aba = bab')).standard;
    const b3b = standardizePresentation(parsePresentation('u, v | u^2 = v^3')).standard;
    const conflicts = detectInvariantConflicts(
      computeDecidableInvariants(b3a),
      computeDecidableInvariants(b3b)
    );
    expect(conflicts).toEqual([]);
  });

  it('computes the free group invariant with rank and sound non-free obstructions', () => {
    const freeOf = (s: string) =>
      computeDecidableInvariants(
        standardizePresentation(parsePresentation(s)).standard
      ).find((r) => r.property === 'free');

    // Free groups F_0, F_1, F_2, F_3
    expect(freeOf('|')?.status).toBe('ProvenTrue');
    expect(freeOf('|')?.value).toContain('Rank 0');

    expect(freeOf('a |')?.status).toBe('ProvenTrue');
    expect(freeOf('a |')?.value).toContain('Rank 1');

    expect(freeOf('a, b |')?.status).toBe('ProvenTrue');
    expect(freeOf('a, b |')?.value).toContain('Rank 2');

    expect(freeOf('a, b, c |')?.status).toBe('ProvenTrue');
    expect(freeOf('a, b, c |')?.value).toContain('Rank 3');

    // Primitive 1-relator in F_2 => F_1 (Z)
    expect(freeOf('a, b | a^2 b a b')?.status).toBe('ProvenTrue');
    expect(freeOf('a, b | a^2 b a b')?.value).toContain('Rank 1');

    // Non-free groups:
    // Z^2 (abelian of rank 2, fails Witt's γ₂/γ₃ check)
    expect(freeOf('a, b | abAB')?.status).toBe('ProvenFalse');
    // Finite cyclic C_3 (torsion in abelianization)
    expect(freeOf('a | a^3')?.status).toBe('ProvenFalse');
    // Trefoil knot group B_3 (non-primitive relator / Δ(t) != 1)
    expect(freeOf('a, b | aba = bab')?.status).toBe('ProvenFalse');
    // A_5 (non-trivial perfect group)
    expect(freeOf('a, b | a^2, b^3, (ab)^5')?.status).toBe('ProvenFalse');
    // Surface group of genus 2: <a,b,c,d | [a,b][c,d]> has β₁=4, γ₂/γ₃ = Z^5 != Z^6
    expect(freeOf('a, b, c, d | abABcdCD')?.status).toBe('ProvenFalse');
  });

  it('deduces sound geometric & structural invariants without false positives', () => {
    const statusMap = (s: string) => {
      const recs = computeDecidableInvariants(
        standardizePresentation(parsePresentation(s)).standard
      );
      return new Map(recs.map((r) => [r.property, r.status]));
    };

    // Trivial group {1}
    const triv = statusMap('|');
    expect(triv.get('hyperbolic')).toBe('ProvenTrue');
    expect(triv.get('cat0')).toBe('ProvenTrue');
    expect(triv.get('residually_finite')).toBe('ProvenTrue');
    expect(triv.get('amenable')).toBe('ProvenTrue');
    expect(triv.get('torsion_free')).toBe('ProvenTrue');
    expect(triv.get('hopfian')).toBe('ProvenTrue');
    expect(triv.get('linear')).toBe('ProvenTrue');
    expect(triv.get('simple')).toBe('ProvenFalse');

    // Prime cyclic C_2 & C_3 are simple, finite, torsion-bearing, hyperbolic, CAT(0)
    const c2 = statusMap('a | a^2');
    expect(c2.get('simple')).toBe('ProvenTrue');
    expect(c2.get('torsion_free')).toBe('ProvenFalse');
    expect(c2.get('hyperbolic')).toBe('ProvenTrue');
    expect(c2.get('cat0')).toBe('ProvenTrue');
    expect(c2.get('residually_finite')).toBe('ProvenTrue');
    expect(c2.get('amenable')).toBe('ProvenTrue');
    expect(c2.get('linear')).toBe('ProvenTrue');

    // Composite cyclic C_4 is not simple
    const c4 = statusMap('a | a^4');
    expect(c4.get('simple')).toBe('ProvenFalse');
    expect(c4.get('torsion_free')).toBe('ProvenFalse');

    // Free group F_2: hyperbolic, CAT(0), RF, torsion-free, Hopfian, linear, NON-amenable, NON-simple
    const f2 = statusMap('a, b |');
    expect(f2.get('hyperbolic')).toBe('ProvenTrue');
    expect(f2.get('cat0')).toBe('ProvenTrue');
    expect(f2.get('residually_finite')).toBe('ProvenTrue');
    expect(f2.get('torsion_free')).toBe('ProvenTrue');
    expect(f2.get('hopfian')).toBe('ProvenTrue');
    expect(f2.get('linear')).toBe('ProvenTrue');
    expect(f2.get('amenable')).toBe('ProvenFalse');
    expect(f2.get('solvable')).toBe('ProvenFalse');
    expect(f2.get('simple')).toBe('ProvenFalse');

    // Infinite dihedral C_2 * C_2: solvable & amenable, hyperbolic, CAT(0), RF, linear, has torsion
    const dinf = statusMap('a, b | a^2, b^2');
    expect(dinf.get('finite')).toBe('ProvenFalse');
    expect(dinf.get('solvable')).toBe('ProvenTrue');
    expect(dinf.get('amenable')).toBe('ProvenTrue');
    expect(dinf.get('hyperbolic')).toBe('ProvenTrue');
    expect(dinf.get('cat0')).toBe('ProvenTrue');
    expect(dinf.get('residually_finite')).toBe('ProvenTrue');
    expect(dinf.get('torsion_free')).toBe('ProvenFalse');
    expect(dinf.get('linear')).toBe('ProvenTrue');
    expect(dinf.get('simple')).toBe('ProvenFalse');

    // Modular group PSL(2,Z) ~= C_2 * C_3: contains F_2 => non-amenable & non-solvable, yet hyperbolic & CAT(0)
    const psl2z = statusMap('a, b | a^2, b^3');
    expect(psl2z.get('amenable')).toBe('ProvenFalse');
    expect(psl2z.get('solvable')).toBe('ProvenFalse');
    expect(psl2z.get('hyperbolic')).toBe('ProvenTrue');
    expect(psl2z.get('cat0')).toBe('ProvenTrue');
    expect(psl2z.get('torsion_free')).toBe('ProvenFalse');

    // Crucial soundness check: Klein bottle group <a, b | a^2 b^2> has 2-torsion in G^ab,
    // yet IS torsion-free — MUST NOT be falsely marked torsion_free = ProvenFalse!
    const klein = statusMap('a, b | a^2 b^2');
    expect(klein.get('torsion_free')).not.toBe('ProvenFalse');
    expect(klein.get('simple')).toBe('ProvenFalse');

    // A_5 is simple — MUST NOT be falsely marked simple = ProvenFalse!
    const a5 = statusMap('a, b | a^2, b^3, (ab)^5');
    expect(a5.get('simple')).not.toBe('ProvenFalse');
    expect(a5.get('solvable')).toBe('ProvenFalse');

    // Rank-1 trivial <a | a^2, a^3> IS torsion-free (trivial group)
    const triv1 = statusMap('a | a^2, a^3');
    expect(triv1.get('torsion_free')).toBe('ProvenTrue');
    expect(triv1.get('simple')).toBe('ProvenFalse');
  });

  it('propagates structural implications from seeded invariants in StaticJsonGraphStore', async () => {
    const store = new StaticJsonGraphStore({
      initialData: {
        schemaVersion: 1,
        edges: [],
        invariants: {
          '2_abAB': [{ property: 'abelian', status: 'ProvenTrue', value: 'Free abelian Z^2' }],
          '2_abab_aaa_bb': [
            { property: 'finite', status: 'ProvenTrue', value: '6 (S₃)' },
            { property: 'abelian', status: 'ProvenFalse', value: 'Non-abelian' },
          ],
        },
      },
      enableLocalStorage: false,
    });

    const z2 = await store.getComponent('2_abAB');
    const z2Map = new Map(z2.invariants.map((r) => [r.property, r.status]));
    expect(z2Map.get('cat0')).toBe('ProvenTrue');
    expect(z2Map.get('hyperbolic')).toBe('ProvenFalse');
    expect(z2Map.get('torsion_free')).toBe('ProvenTrue');
    expect(z2Map.get('residually_finite')).toBe('ProvenTrue');
    expect(z2Map.get('amenable')).toBe('ProvenTrue');
    expect(z2Map.get('hopfian')).toBe('ProvenTrue');
    expect(z2Map.get('linear')).toBe('ProvenTrue');
    expect(z2Map.get('nilpotent')).toBe('ProvenTrue');
    expect(z2Map.get('solvable')).toBe('ProvenTrue');
    expect(z2Map.get('simple')).toBe('ProvenFalse');

    const s3 = await store.getComponent('2_abab_aaa_bb');
    const s3Map = new Map(s3.invariants.map((r) => [r.property, r.status]));
    expect(s3Map.get('hyperbolic')).toBe('ProvenTrue');
    expect(s3Map.get('cat0')).toBe('ProvenTrue');
    expect(s3Map.get('residually_finite')).toBe('ProvenTrue');
    expect(s3Map.get('amenable')).toBe('ProvenTrue');
    expect(s3Map.get('hopfian')).toBe('ProvenTrue');
    expect(s3Map.get('linear')).toBe('ProvenTrue');
    expect(s3Map.get('torsion_free')).toBe('ProvenFalse');
    expect(s3Map.get('simple')).toBe('ProvenFalse');
  });
});
