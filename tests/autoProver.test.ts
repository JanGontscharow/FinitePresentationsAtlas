import { describe, expect, it } from 'vitest';
import { autoProveIsomorphism } from '../src/math/autoProver';
import { flattenCanonicalPresentation } from '../src/math/canonicalId';
import type { GeneratorMap } from '../src/math/contracts';
import { freelyReduce, substituteWord } from '../src/math/freeGroup';
import { normalizePresentation } from '../src/math/normalize';
import { parseGeneratorMap, parsePresentation } from '../src/math/parser';
import { verifyIsomorphismCertificate } from '../src/math/verifyCertificate';

/**
 * Helper: normalizes both user-written presentations and translates user-written
 * (phi, psi) into canonical coordinates automatically (same logic as Smart State UX).
 */
function proveNormalizedIsomorphism(
  sourceStr: string,
  targetStr: string,
  phiStr: string,
  psiStr: string,
  timeoutMs = 8000,
  maxRules = 5000
) {
  const rawS = parsePresentation(sourceStr);
  const rawT = parsePresentation(targetStr);
  const normS = normalizePresentation(rawS);
  const normT = normalizePresentation(rawT);

  const rawPhi = parseGeneratorMap(phiStr);
  const rawPsi = parseGeneratorMap(psiStr);

  // Translate canonical source gen -> raw source -> raw target -> canonical target
  const flatS = flattenCanonicalPresentation(normS.canonical);
  const flatT = flattenCanonicalPresentation(normT.canonical);

  const canonPhi: GeneratorMap = {};
  for (const cg of flatS.generators) {
    const inRawS = normS.fromCanonical[cg];
    const inRawT = substituteWord(inRawS, rawPhi);
    canonPhi[cg] = freelyReduce(substituteWord(inRawT, normT.toCanonical));
  }

  const canonPsi: GeneratorMap = {};
  for (const cg of flatT.generators) {
    const inRawT = normT.fromCanonical[cg];
    const inRawS = substituteWord(inRawT, rawPsi);
    canonPsi[cg] = freelyReduce(substituteWord(inRawS, normS.toCanonical));
  }

  const result = autoProveIsomorphism(
    normS.canonical,
    normT.canonical,
    canonPhi,
    canonPsi,
    { timeoutMs, maxRules }
  );

  if (result.valid && result.witnesses) {
    // Independently re-verify with the deterministic verifier
    const deterministicCheck = verifyIsomorphismCertificate(
      normS.canonical,
      normT.canonical,
      canonPhi,
      canonPsi,
      result.witnesses
    );
    expect(deterministicCheck.valid).toBe(true);
  }

  return { normS, normT, canonPhi, canonPsi, result };
}

describe('Proof-Carrying Knuth-Bendix Auto-Prover (ported from Julia test/morphism.jl)', () => {
  it('proves S3 rotation-reflection ≅ involution presentation', () => {
    const { result } = proveNormalizedIsomorphism(
      'r, s | r^3, s^2, srsr',
      'x, y | x^2, y^2, xyxyxy',
      'r -> xy, s -> x',
      'x -> s, y -> sr'
    );
    expect(result.valid).toBe(true);
    expect(result.witnesses).toBeDefined();
  });

  it('proves D4 dihedral group of order 8 isomorphism', () => {
    const { result } = proveNormalizedIsomorphism(
      'r, s | r^4, s^2, srsr',
      'x, y | x^2, y^2, (xy)^4',
      'r -> xy, s -> x',
      'x -> s, y -> sr'
    );
    expect(result.valid).toBe(true);
  });

  it('proves infinite dihedral D_inf ≅ C2 * C2 (free product)', () => {
    const { normT, result } = proveNormalizedIsomorphism(
      'r, s | s^2, srsr',
      's, t | s^2, t^2',
      'r -> st, s -> s',
      's -> s, t -> sr'
    );
    expect(normT.canonical.id).toBe('1_aa~1_aa');
    expect(result.valid).toBe(true);
  });

  it('proves Klein four-group V4 isomorphism', () => {
    const { result } = proveNormalizedIsomorphism(
      'a, b | a^2, b^2, abAB',
      'x, y | x^2, y^2, xyxy',
      'a -> x, b -> y',
      'x -> a, y -> b'
    );
    expect(result.valid).toBe(true);
  });

  it('proves C6 ≅ C2 x C3 isomorphism', () => {
    const { result } = proveNormalizedIsomorphism(
      'a | a^6',
      'x, y | x^2, y^3, xyXY',
      'a -> xy',
      'x -> a^3, y -> a^4'
    );
    expect(result.valid).toBe(true);
  });

  it('proves Quaternion group Q8 two-relator isomorphism', () => {
    const { result } = proveNormalizedIsomorphism(
      'i, j | i^4, i^2J^2, jiJi',
      'x, y | xyxY, yxyX',
      'i -> x, j -> y',
      'x -> i, y -> j'
    );
    expect(result.valid).toBe(true);
  });

  it('proves Braid group B3 central presentation isomorphism ⟨a,b|aba=bab⟩ ≅ ⟨u,v|u²=v³⟩', () => {
    const { result } = proveNormalizedIsomorphism(
      'a, b | aba = bab',
      'u, v | u^2 = v^3',
      'a -> Vu, b -> Uv^2',
      'u -> aba, v -> ab',
      10000,
      10000
    );
    expect(result.valid).toBe(true);
  });

  it('proves rank-two free group F2 Nielsen automorphism', () => {
    const { result } = proveNormalizedIsomorphism(
      'a, b |',
      'x, y |',
      'a -> x, b -> xy',
      'x -> a, y -> Ab'
    );
    expect(result.valid).toBe(true);
  });

  it('proves rank-two free abelian group Z^2 presentation isomorphism', () => {
    const { result } = proveNormalizedIsomorphism(
      'a, b | abAB',
      'x, y | x^2yXXY, xyXY',
      'a -> x, b -> xy',
      'x -> a, y -> Ab'
    );
    expect(result.valid).toBe(true);
  });

  it('rejects invalid non-isomorphism cleanly', () => {
    const { result } = proveNormalizedIsomorphism(
      'a | a^3',
      'x | x^2',
      'a -> x',
      'x -> a'
    );
    expect(result.valid).toBe(false);
    expect(result.status).toBe('invalid');
  });
});
