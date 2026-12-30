import { describe, expect, it } from 'vitest';
import { autoProveIsomorphism, autoProveRawIsomorphism } from '../src/math/isomorphism/autoProver';
import {
  applySignedPermutation,
  concatWords,
  invertWord,
  rotateWord,
} from '../src/math/representation/freeGroup';
import { parseGeneratorMap, parsePresentation } from '../src/math/representation/parser';
import { flattenStandardPresentation } from '../src/math/representation/standardId';
import {
  buildIdentityStandardizationWithWitnesses,
  checkRawPresentationStandard,
  standardizePresentationWithWitnesses,
} from '../src/math/enumeration/standardize';
import {
  verifyIsomorphismCertificate,
  verifyRawIsomorphismCertificate,
} from '../src/math/isomorphism/verifyCertificate';
import {
  buildIdentityIsomorphismWitness,
  liftCertificateRawToStandard,
  liftMapsRawToStandard,
  pullCertificateStandardToRaw,
  pullMapsStandardToRaw,
} from '../src/math/isomorphism/witnessAlgebra';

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

describe('Deterministic Standardization Witnesses & Commutative Square Lifting', () => {
  it('produces deterministically valid witnesses for standardization across diverse raw presentations', () => {
    const cases = [
      '|',
      'a, b | a, b',
      'x, y |',
      'r, s | r^3, s^2, srsr',
      'x, y | x^2, y^2, (xy)^3',
      'a, b, c | abc, b^2c^3',
      'x, y, z | x^-1 y z, y^2 z^3',
      'p, q, r | p^2, q^3',
      'a, b | aA, baB, b^3',
      'a, b | abAB, baBA, b^2, b^2',
      'a, b, c, d | aB, bC, cD, d^4',
      'm, n, p | mnp, m^2 n^-2, p^3',
    ];

    for (const rawStr of cases) {
      const raw = parsePresentation(rawStr);
      const stdRes = standardizePresentationWithWitnesses(raw);
      const flatStd = flattenStandardPresentation(stdRes.standard);

      const check = verifyRawIsomorphismCertificate(
        raw,
        flatStd,
        stdRes.toStandard,
        stdRes.fromStandard,
        stdRes.witnesses
      );
      expect(check.valid, `Failed on '${rawStr}': ${check.error ?? ''}`).toBe(true);
    }
  });

  it('produces valid standardization witnesses under random relabelings, rotations, inversions, and free insertions', () => {
    const rng = mulberry32(20261228);
    const bases = [
      'a, b | abAB, b^2',
      'a, b, c | abc, b^2c^3',
      'a, b, c | a^2, b^3, cbcB',
    ];

    for (const src of bases) {
      const base = parsePresentation(src);
      for (let trial = 0; trial < 20; trial++) {
        const rank = base.generators.length;
        const perm = Array.from({ length: rank }, (_, i) => i + 1);
        for (let i = rank - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [perm[i], perm[j]] = [perm[j], perm[i]];
        }
        const signedPerm = perm.map((g) => (rng() < 0.5 ? g : -g));
        const transformedRels = base.relators.map((rel) => {
          let w = applySignedPermutation(rel, signedPerm);
          if (rng() < 0.5) w = invertWord(w);
          w = rotateWord(w, Math.floor(rng() * Math.max(1, w.length)));
          const g = 1 + Math.floor(rng() * rank);
          w = concatWords([g], w, [-g]);
          return w;
        });

        const raw = { generators: base.generators, relators: transformedRels };
        const stdRes = standardizePresentationWithWitnesses(raw);
        const flatStd = flattenStandardPresentation(stdRes.standard);

        const check = verifyRawIsomorphismCertificate(
          raw,
          flatStd,
          stdRes.toStandard,
          stdRes.fromStandard,
          stdRes.witnesses
        );
        expect(check.valid, check.error).toBe(true);
      }
    }
  });

  it('lifts a verified non-standard S3 isomorphism to a verified standard certificate with zero extra search', () => {
    const rawP = parsePresentation('r, s | r^3, s^2, srsr');
    const rawQ = parsePresentation('x, y | x^2, y^2, (xy)^3');

    const phiRaw = parseGeneratorMap('r -> xy, s -> x');
    const psiRaw = parseGeneratorMap('x -> s, y -> sr');

    const rawProof = autoProveRawIsomorphism(rawP, rawQ, phiRaw, psiRaw, {
      timeoutMs: 4000,
      maxRules: 2000,
    });
    expect(rawProof.valid, rawProof.error).toBe(true);
    expect(rawProof.witnesses).toBeDefined();

    const stdP = standardizePresentationWithWitnesses(rawP);
    const stdQ = standardizePresentationWithWitnesses(rawQ);
    const flatStdP = flattenStandardPresentation(stdP.standard);
    const flatStdQ = flattenStandardPresentation(stdQ.standard);

    const lifted = liftCertificateRawToStandard({
      rawSource: rawP,
      stdSource: flatStdP,
      toStdSource: stdP.toStandard,
      fromStdSource: stdP.fromStandard,
      sourceStdWitnesses: stdP.witnesses,
      rawTarget: rawQ,
      stdTarget: flatStdQ,
      toStdTarget: stdQ.toStandard,
      fromStdTarget: stdQ.fromStandard,
      targetStdWitnesses: stdQ.witnesses,
      phiRaw,
      psiRaw,
      rawWitnesses: rawProof.witnesses!,
    });

    // Check maps match map-only lifting
    const mapsOnly = liftMapsRawToStandard({
      sourceStdGenerators: flatStdP.generators,
      targetStdGenerators: flatStdQ.generators,
      fromStandardSource: stdP.fromStandard,
      toStandardSource: stdP.toStandard,
      fromStandardTarget: stdQ.fromStandard,
      toStandardTarget: stdQ.toStandard,
      phiRaw,
      psiRaw,
    });
    expect(lifted.phiStd).toEqual(mapsOnly.phiStd);
    expect(lifted.psiStd).toEqual(mapsOnly.psiStd);

    // Mandatory deterministic verification of the lifted standard certificate
    const stdCheck = verifyIsomorphismCertificate(
      stdP.standard,
      stdQ.standard,
      lifted.phiStd,
      lifted.psiStd,
      lifted.stdWitnesses
    );
    expect(stdCheck.valid, stdCheck.error).toBe(true);
  });

  it('lifts and pulls certificates across abbreviation-eliminating standardizations', () => {
    // Both presentations have redundant abbreviation generators!
    // P = <x, y, z | z = xy, x^2, y^2, z^3>  (~ S_3)
    // Q = <u, v, w | w = vu, u^3, v^2, vuvu> (~ S_3)
    const rawP = parsePresentation('x, y, z | Zxy, x^2, y^2, z^3');
    const rawQ = parsePresentation('u, v, w | Wvu, u^3, v^2, vuvu');

    // Isomorphism P -> Q: x |-> v, y |-> vu (= w), z |-> v*v*u = u
    // Inverse Q -> P: u |-> xy (= z), v |-> x, w |-> y
    const phiRaw = parseGeneratorMap('x -> v, y -> w, z -> u');
    const psiRaw = parseGeneratorMap('u -> z, v -> x, w -> y');

    const rawProof = autoProveRawIsomorphism(rawP, rawQ, phiRaw, psiRaw, {
      timeoutMs: 4000,
      maxRules: 2500,
    });
    expect(rawProof.valid, rawProof.error).toBe(true);

    const stdP = standardizePresentationWithWitnesses(rawP);
    const stdQ = standardizePresentationWithWitnesses(rawQ);
    expect(stdP.eliminatedAbbreviations.length).toBeGreaterThan(0);
    expect(stdQ.eliminatedAbbreviations.length).toBeGreaterThan(0);

    const flatStdP = flattenStandardPresentation(stdP.standard);
    const flatStdQ = flattenStandardPresentation(stdQ.standard);

    // Lift Raw -> Standard
    const lifted = liftCertificateRawToStandard({
      rawSource: rawP,
      stdSource: flatStdP,
      toStdSource: stdP.toStandard,
      fromStdSource: stdP.fromStandard,
      sourceStdWitnesses: stdP.witnesses,
      rawTarget: rawQ,
      stdTarget: flatStdQ,
      toStdTarget: stdQ.toStandard,
      fromStdTarget: stdQ.fromStandard,
      targetStdWitnesses: stdQ.witnesses,
      phiRaw,
      psiRaw,
      rawWitnesses: rawProof.witnesses!,
    });

    const stdCheck = verifyIsomorphismCertificate(
      stdP.standard,
      stdQ.standard,
      lifted.phiStd,
      lifted.psiStd,
      lifted.stdWitnesses
    );
    expect(stdCheck.valid, stdCheck.error).toBe(true);

    // Now verify directly on Standard and pull Standard -> Raw
    const directStdProof = autoProveIsomorphism(
      stdP.standard,
      stdQ.standard,
      lifted.phiStd,
      lifted.psiStd,
      { timeoutMs: 4000, maxRules: 2500 }
    );
    expect(directStdProof.valid, directStdProof.error).toBe(true);

    const pulled = pullCertificateStandardToRaw({
      rawSource: rawP,
      stdSource: flatStdP,
      toStdSource: stdP.toStandard,
      fromStdSource: stdP.fromStandard,
      sourceStdWitnesses: stdP.witnesses,
      rawTarget: rawQ,
      stdTarget: flatStdQ,
      toStdTarget: stdQ.toStandard,
      fromStdTarget: stdQ.fromStandard,
      targetStdWitnesses: stdQ.witnesses,
      phiStd: lifted.phiStd,
      psiStd: lifted.psiStd,
      stdWitnesses: directStdProof.witnesses!,
    });

    const pulledMaps = pullMapsStandardToRaw({
      sourceRawGenerators: rawP.generators,
      targetRawGenerators: rawQ.generators,
      fromStandardSource: stdP.fromStandard,
      toStandardSource: stdP.toStandard,
      fromStandardTarget: stdQ.fromStandard,
      toStandardTarget: stdQ.toStandard,
      phiStd: lifted.phiStd,
      psiStd: lifted.psiStd,
    });
    expect(pulled.phiRaw).toEqual(pulledMaps.phiRaw);
    expect(pulled.psiRaw).toEqual(pulledMaps.psiRaw);

    const rawCheck = verifyRawIsomorphismCertificate(
      rawP,
      rawQ,
      pulled.phiRaw,
      pulled.psiRaw,
      pulled.rawWitnesses
    );
    expect(rawCheck.valid, rawCheck.error).toBe(true);
  });

  it('handles trivial-group standardizations cleanly around the square', () => {
    const rawP = parsePresentation('a, b | a, b');
    const rawQ = parsePresentation('x | x');
    const phiRaw = parseGeneratorMap('a -> x, b -> 1');
    const psiRaw = parseGeneratorMap('x -> a');

    const rawProof = autoProveRawIsomorphism(rawP, rawQ, phiRaw, psiRaw);
    expect(rawProof.valid, rawProof.error).toBe(true);

    const stdP = standardizePresentationWithWitnesses(rawP);
    const stdQ = standardizePresentationWithWitnesses(rawQ);
    expect(stdP.standard.id).toBe('0');
    expect(stdQ.standard.id).toBe('0');

    const lifted = liftCertificateRawToStandard({
      rawSource: rawP,
      stdSource: flattenStandardPresentation(stdP.standard),
      toStdSource: stdP.toStandard,
      fromStdSource: stdP.fromStandard,
      sourceStdWitnesses: stdP.witnesses,
      rawTarget: rawQ,
      stdTarget: flattenStandardPresentation(stdQ.standard),
      toStdTarget: stdQ.toStandard,
      fromStdTarget: stdQ.fromStandard,
      targetStdWitnesses: stdQ.witnesses,
      phiRaw,
      psiRaw,
      rawWitnesses: rawProof.witnesses!,
    });

    const stdCheck = verifyIsomorphismCertificate(
      stdP.standard,
      stdQ.standard,
      lifted.phiStd,
      lifted.psiStd,
      lifted.stdWitnesses
    );
    expect(stdCheck.valid, stdCheck.error).toBe(true);
  });

  it('accurately detects already-standard presentations and builds valid identity witnesses', () => {
    const stdCases = ['|', 'a |', 'a | aa', 'a, b | abAB'];
    for (const s of stdCases) {
      const raw = parsePresentation(s);
      const detected = checkRawPresentationStandard(raw);
      expect(detected, `Expected '${s}' to be detected as standard`).not.toBeNull();

      const idStd = buildIdentityStandardizationWithWitnesses(detected!);
      const flat = flattenStandardPresentation(detected!);
      const check = verifyRawIsomorphismCertificate(
        raw,
        flat,
        idStd.toStandard,
        idStd.fromStandard,
        idStd.witnesses
      );
      expect(check.valid, check.error).toBe(true);
    }

    const nonStdCases = [
      'r, s | r^3, s^2, srsr',
      'x | xx',
      'a, b | baBA',
      'a, b | a, b',
      'a, b, c | abc, b^2c^3',
      'a | aA',
    ];
    for (const s of nonStdCases) {
      const raw = parsePresentation(s);
      expect(
        checkRawPresentationStandard(raw),
        `Expected '${s}' to be non-standard`
      ).toBeNull();
    }
  });

  it('lifts and pulls certificates across one-sided commuting triangles (left and right)', () => {
    const rawP = parsePresentation('r, s | r^3, s^2, srsr');
    const rawQ = parsePresentation('x, y | x^2, y^2, (xy)^3');
    const stdP = standardizePresentationWithWitnesses(rawP);
    const stdQ = standardizePresentationWithWitnesses(rawQ);
    const flatStdP = flattenStandardPresentation(stdP.standard);
    const flatStdQ = flattenStandardPresentation(stdQ.standard);

    const phiRaw = parseGeneratorMap('r -> xy, s -> x');
    const psiRaw = parseGeneratorMap('x -> s, y -> sr');
    const rawProof = autoProveRawIsomorphism(rawP, rawQ, phiRaw, psiRaw, {
      timeoutMs: 4000,
      maxRules: 2000,
    });
    expect(rawProof.valid, rawProof.error).toBe(true);

    // Left triangle: P standardized to P_std, Q stays raw (identity on target)
    const idQ = buildIdentityIsomorphismWitness(rawQ);
    const leftTri = liftCertificateRawToStandard({
      rawSource: rawP,
      stdSource: flatStdP,
      toStdSource: stdP.toStandard,
      fromStdSource: stdP.fromStandard,
      sourceStdWitnesses: stdP.witnesses,
      rawTarget: rawQ,
      stdTarget: rawQ,
      toStdTarget: idQ.phi,
      fromStdTarget: idQ.psi,
      targetStdWitnesses: idQ.witnesses,
      phiRaw,
      psiRaw,
      rawWitnesses: rawProof.witnesses!,
    });
    const leftCheck = verifyRawIsomorphismCertificate(
      flatStdP,
      rawQ,
      leftTri.phiStd,
      leftTri.psiStd,
      leftTri.stdWitnesses
    );
    expect(leftCheck.valid, leftCheck.error).toBe(true);

    // Pull back from Left triangle diagonal -> top raw edge
    const leftPulled = pullCertificateStandardToRaw({
      rawSource: rawP,
      stdSource: flatStdP,
      toStdSource: stdP.toStandard,
      fromStdSource: stdP.fromStandard,
      sourceStdWitnesses: stdP.witnesses,
      rawTarget: rawQ,
      stdTarget: rawQ,
      toStdTarget: idQ.phi,
      fromStdTarget: idQ.psi,
      targetStdWitnesses: idQ.witnesses,
      phiStd: leftTri.phiStd,
      psiStd: leftTri.psiStd,
      stdWitnesses: leftTri.stdWitnesses,
    });
    const leftPullCheck = verifyRawIsomorphismCertificate(
      rawP,
      rawQ,
      leftPulled.phiRaw,
      leftPulled.psiRaw,
      leftPulled.rawWitnesses
    );
    expect(leftPullCheck.valid, leftPullCheck.error).toBe(true);

    // Right triangle: P stays raw (identity on source), Q standardized to Q_std
    const idP = buildIdentityIsomorphismWitness(rawP);
    const rightTri = liftCertificateRawToStandard({
      rawSource: rawP,
      stdSource: rawP,
      toStdSource: idP.phi,
      fromStdSource: idP.psi,
      sourceStdWitnesses: idP.witnesses,
      rawTarget: rawQ,
      stdTarget: flatStdQ,
      toStdTarget: stdQ.toStandard,
      fromStdTarget: stdQ.fromStandard,
      targetStdWitnesses: stdQ.witnesses,
      phiRaw,
      psiRaw,
      rawWitnesses: rawProof.witnesses!,
    });
    const rightCheck = verifyRawIsomorphismCertificate(
      rawP,
      flatStdQ,
      rightTri.phiStd,
      rightTri.psiStd,
      rightTri.stdWitnesses
    );
    expect(rightCheck.valid, rightCheck.error).toBe(true);
  });

  it('propagates a certificate authored on a square diagonal to raw, the opposite diagonal, and bottom standard edge', () => {
    const rawP = parsePresentation('r, s | r^3, s^2, srsr');
    const rawQ = parsePresentation('x, y | x^2, y^2, (xy)^3');
    const stdP = standardizePresentationWithWitnesses(rawP);
    const stdQ = standardizePresentationWithWitnesses(rawQ);
    const flatStdP = flattenStandardPresentation(stdP.standard);
    const flatStdQ = flattenStandardPresentation(stdQ.standard);
    const idP = buildIdentityIsomorphismWitness(rawP);
    const idQ = buildIdentityIsomorphismWitness(rawQ);

    // Derive maps for diagUp (P_std <-> Q) and prove directly on diagUp
    const basePhiRaw = parseGeneratorMap('r -> xy, s -> x');
    const basePsiRaw = parseGeneratorMap('x -> s, y -> sr');
    const diagUpMaps = liftMapsRawToStandard({
      sourceStdGenerators: flatStdP.generators,
      targetStdGenerators: rawQ.generators,
      fromStandardSource: stdP.fromStandard,
      toStandardSource: stdP.toStandard,
      fromStandardTarget: idQ.psi,
      toStandardTarget: idQ.phi,
      phiRaw: basePhiRaw,
      psiRaw: basePsiRaw,
    });

    const diagUpProof = autoProveRawIsomorphism(
      flatStdP,
      rawQ,
      diagUpMaps.phiStd,
      diagUpMaps.psiStd,
      { timeoutMs: 4000, maxRules: 2500 }
    );
    expect(diagUpProof.valid, diagUpProof.error).toBe(true);

    // Step 1: Pull diagUp -> raw
    const pulledRaw = pullCertificateStandardToRaw({
      rawSource: rawP,
      stdSource: flatStdP,
      toStdSource: stdP.toStandard,
      fromStdSource: stdP.fromStandard,
      sourceStdWitnesses: stdP.witnesses,
      rawTarget: rawQ,
      stdTarget: rawQ,
      toStdTarget: idQ.phi,
      fromStdTarget: idQ.psi,
      targetStdWitnesses: idQ.witnesses,
      phiStd: diagUpMaps.phiStd,
      psiStd: diagUpMaps.psiStd,
      stdWitnesses: diagUpProof.witnesses!,
    });
    const rawCheck = verifyRawIsomorphismCertificate(
      rawP,
      rawQ,
      pulledRaw.phiRaw,
      pulledRaw.psiRaw,
      pulledRaw.rawWitnesses
    );
    expect(rawCheck.valid, rawCheck.error).toBe(true);

    // Step 2: Lift raw -> diagDown (P <-> Q_std)
    const liftedDiagDown = liftCertificateRawToStandard({
      rawSource: rawP,
      stdSource: rawP,
      toStdSource: idP.phi,
      fromStdSource: idP.psi,
      sourceStdWitnesses: idP.witnesses,
      rawTarget: rawQ,
      stdTarget: flatStdQ,
      toStdTarget: stdQ.toStandard,
      fromStdTarget: stdQ.fromStandard,
      targetStdWitnesses: stdQ.witnesses,
      phiRaw: pulledRaw.phiRaw,
      psiRaw: pulledRaw.psiRaw,
      rawWitnesses: pulledRaw.rawWitnesses,
    });
    const diagDownCheck = verifyRawIsomorphismCertificate(
      rawP,
      flatStdQ,
      liftedDiagDown.phiStd,
      liftedDiagDown.psiStd,
      liftedDiagDown.stdWitnesses
    );
    expect(diagDownCheck.valid, diagDownCheck.error).toBe(true);

    // Step 3: Lift raw -> std (P_std <-> Q_std) for Atlas linking
    const liftedStd = liftCertificateRawToStandard({
      rawSource: rawP,
      stdSource: flatStdP,
      toStdSource: stdP.toStandard,
      fromStdSource: stdP.fromStandard,
      sourceStdWitnesses: stdP.witnesses,
      rawTarget: rawQ,
      stdTarget: flatStdQ,
      toStdTarget: stdQ.toStandard,
      fromStdTarget: stdQ.fromStandard,
      targetStdWitnesses: stdQ.witnesses,
      phiRaw: pulledRaw.phiRaw,
      psiRaw: pulledRaw.psiRaw,
      rawWitnesses: pulledRaw.rawWitnesses,
    });
    const stdCheck = verifyIsomorphismCertificate(
      stdP.standard,
      stdQ.standard,
      liftedStd.phiStd,
      liftedStd.psiStd,
      liftedStd.stdWitnesses
    );
    expect(stdCheck.valid, stdCheck.error).toBe(true);
  });
});
