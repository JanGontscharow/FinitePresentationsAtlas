import { describe, expect, it } from 'vitest';
import {
  computeAbelianization,
  computeDecidableInvariants,
  detectInvariantConflicts,
} from '../src/math/invariants/invariants';
import { standardizePresentation } from '../src/math/enumeration/standardize';
import { parsePresentation } from '../src/math/representation/parser';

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
});
