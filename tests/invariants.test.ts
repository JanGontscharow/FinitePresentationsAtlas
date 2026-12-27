import { describe, expect, it } from 'vitest';
import {
  computeAbelianization,
  computeDecidableInvariants,
  detectInvariantConflicts,
} from '../src/math/invariants';
import { normalizePresentation } from '../src/math/normalize';
import { parsePresentation } from '../src/math/parser';

describe('Decidable Invariants (Smith Normal Form Abelianization & Conflict Guard)', () => {
  it('computes exact abelianizations for standard groups', () => {
    const ab = (s: string) =>
      computeAbelianization(normalizePresentation(parsePresentation(s)).canonical);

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
    const s3 = normalizePresentation(parsePresentation('r, s | r^3, s^2, srsr')).canonical;
    const z2 = normalizePresentation(parsePresentation('a, b | abAB')).canonical;
    const invS3 = computeDecidableInvariants(s3);
    const invZ2 = computeDecidableInvariants(z2);

    const conflicts = detectInvariantConflicts(invS3, invZ2);
    expect(conflicts.some((c) => c.property === 'abelianization')).toBe(true);
  });

  it('reports zero conflicts for isomorphic presentations', () => {
    const b3a = normalizePresentation(parsePresentation('a, b | aba = bab')).canonical;
    const b3b = normalizePresentation(parsePresentation('u, v | u^2 = v^3')).canonical;
    const conflicts = detectInvariantConflicts(
      computeDecidableInvariants(b3a),
      computeDecidableInvariants(b3b)
    );
    expect(conflicts).toEqual([]);
  });
});
