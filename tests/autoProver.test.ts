import { describe, expect, it } from 'vitest';
import { autoProveIsomorphism } from '../src/math/isomorphism/autoProver';
import { flattenStandardPresentation } from '../src/math/representation/standardId';
import type { GeneratorMap } from '../src/math/representation/contracts';
import { freelyReduce, substituteWord } from '../src/math/representation/freeGroup';
import { standardizePresentation } from '../src/math/enumeration/standardize';
import { parseGeneratorMap, parsePresentation } from '../src/math/representation/parser';
import { verifyIsomorphismCertificate } from '../src/math/isomorphism/verifyCertificate';

/**
 * Helper: standardizes both user-written presentations and translates user-written
 * (phi, psi) into standard coordinates automatically (same logic as Smart State UX).
 */
function proveStandardizedIsomorphism(
  sourceStr: string,
  targetStr: string,
  phiStr: string,
  psiStr: string,
  timeoutMs = 8000,
  maxRules = 5000
) {
  const rawS = parsePresentation(sourceStr);
  const rawT = parsePresentation(targetStr);
  const stdS = standardizePresentation(rawS);
  const stdT = standardizePresentation(rawT);

  const rawPhi = parseGeneratorMap(phiStr);
  const rawPsi = parseGeneratorMap(psiStr);

  // Translate standard source gen -> raw source -> raw target -> standard target
  const flatS = flattenStandardPresentation(stdS.standard);
  const flatT = flattenStandardPresentation(stdT.standard);

  const stdPhi: GeneratorMap = {};
  for (const cg of flatS.generators) {
    const inRawS = stdS.fromStandard[cg];
    const inRawT = substituteWord(inRawS, rawPhi);
    stdPhi[cg] = freelyReduce(substituteWord(inRawT, stdT.toStandard));
  }

  const stdPsi: GeneratorMap = {};
  for (const cg of flatT.generators) {
    const inRawT = stdT.fromStandard[cg];
    const inRawS = substituteWord(inRawT, rawPsi);
    stdPsi[cg] = freelyReduce(substituteWord(inRawS, stdS.toStandard));
  }

  const result = autoProveIsomorphism(
    stdS.standard,
    stdT.standard,
    stdPhi,
    stdPsi,
    { timeoutMs, maxRules }
  );

  if (result.valid && result.witnesses) {
    // Independently re-verify with the deterministic verifier
    const deterministicCheck = verifyIsomorphismCertificate(
      stdS.standard,
      stdT.standard,
      stdPhi,
      stdPsi,
      result.witnesses
    );
    expect(deterministicCheck.valid).toBe(true);
  }

  return { stdS, stdT, stdPhi, stdPsi, result };
}

describe('Proof-Carrying Knuth-Bendix Auto-Prover (ported from Julia test/morphism.jl)', () => {
  it('proves S3 rotation-reflection ≅ involution presentation', () => {
    const { result } = proveStandardizedIsomorphism(
      'r, s | r^3, s^2, srsr',
      'x, y | x^2, y^2, xyxyxy',
      'r -> xy, s -> x',
      'x -> s, y -> sr'
    );
    expect(result.valid).toBe(true);
    expect(result.witnesses).toBeDefined();
  });

  it('proves D4 dihedral group of order 8 isomorphism', () => {
    const { result } = proveStandardizedIsomorphism(
      'r, s | r^4, s^2, srsr',
      'x, y | x^2, y^2, (xy)^4',
      'r -> xy, s -> x',
      'x -> s, y -> sr'
    );
    expect(result.valid).toBe(true);
  });

  it('proves infinite dihedral D_inf ≅ C2 * C2 (free product)', () => {
    const { stdT, result } = proveStandardizedIsomorphism(
      'r, s | s^2, srsr',
      's, t | s^2, t^2',
      'r -> st, s -> s',
      's -> s, t -> sr'
    );
    expect(stdT.standard.id).toBe('1_aa~1_aa');
    expect(result.valid).toBe(true);
  });

  it('proves Klein four-group V4 isomorphism', () => {
    const { result } = proveStandardizedIsomorphism(
      'a, b | a^2, b^2, abAB',
      'x, y | x^2, y^2, xyxy',
      'a -> x, b -> y',
      'x -> a, y -> b'
    );
    expect(result.valid).toBe(true);
  });

  it('proves C6 ≅ C2 x C3 isomorphism', () => {
    const { result } = proveStandardizedIsomorphism(
      'a | a^6',
      'x, y | x^2, y^3, xyXY',
      'a -> xy',
      'x -> a^3, y -> a^4'
    );
    expect(result.valid).toBe(true);
  });

  it('proves Quaternion group Q8 two-relator isomorphism', () => {
    const { result } = proveStandardizedIsomorphism(
      'i, j | i^4, i^2J^2, jiJi',
      'x, y | xyxY, yxyX',
      'i -> x, j -> y',
      'x -> i, y -> j'
    );
    expect(result.valid).toBe(true);
  });

  it('proves Braid group B3 central presentation isomorphism ⟨a,b|aba=bab⟩ ≅ ⟨u,v|u²=v³⟩', () => {
    const { result } = proveStandardizedIsomorphism(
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
    const { result } = proveStandardizedIsomorphism(
      'a, b |',
      'x, y |',
      'a -> x, b -> xy',
      'x -> a, y -> Ab'
    );
    expect(result.valid).toBe(true);
  });

  it('proves rank-two free abelian group Z^2 presentation isomorphism', () => {
    const { result } = proveStandardizedIsomorphism(
      'a, b | abAB',
      'x, y | x^2yXXY, xyXY',
      'a -> x, b -> xy',
      'x -> a, y -> Ab'
    );
    expect(result.valid).toBe(true);
  });

  it('rejects invalid non-isomorphism cleanly', () => {
    const { result } = proveStandardizedIsomorphism(
      'a | a^3',
      'x | x^2',
      'a -> x',
      'x -> a'
    );
    expect(result.valid).toBe(false);
    expect(result.status).toBe('invalid');
  });
});
