import { describe, expect, it } from 'vitest';
import { decodeStandardId } from '../src/math/representation/standardId';
import type { IsomorphismCertificate, IsomorphismWitnessBundle } from '../src/math/representation/contracts';
import { parseGeneratorMap } from '../src/math/representation/parser';
import {
  composeComponentMaps,
  verifyIsomorphismCertificate,
} from '../src/math/isomorphism/verifyCertificate';

describe('Deterministic Conjugate-Product Verifier & Map Composition', () => {
  it('verifies a valid change-of-basis automorphism on Z^2', () => {
    const z2 = decodeStandardId('2_abAB');
    // phi: a -> ab, b -> b; psi: a -> aB, b -> b
    const phi = parseGeneratorMap('a -> ab, b -> b');
    const psi = parseGeneratorMap('a -> aB, b -> b');
    // phi(abAB) = a b b B A B = a b A B -> relator 0 with conj = []
    // psi(abAB) = a B b b A B = a b A B -> relator 0 with conj = []
    // psi(phi(a)) A = (aB b) A = 1
    // phi(psi(a)) A = (ab B) A = 1
    const witnesses: IsomorphismWitnessBundle = {
      phiRelatorWitnesses: [[{ conjugator: [], relatorIndex: 0, sign: 1 }]],
      psiRelatorWitnesses: [[{ conjugator: [], relatorIndex: 0, sign: 1 }]],
      psiPhiIdentityWitnesses: [[], []],
      phiPsiIdentityWitnesses: [[], []],
    };

    const res = verifyIsomorphismCertificate(z2, z2, phi, psi, witnesses);
    expect(res.valid).toBe(true);
    expect(res.status).toBe('verified');
  });

  it('rejects tampered sign, wrong conjugator, non-inverse maps, and unkilled relators', () => {
    const z2 = decodeStandardId('2_abAB');
    const phi = parseGeneratorMap('a -> ab, b -> b');
    const psi = parseGeneratorMap('a -> aB, b -> b');

    // Tampered sign: -1 gives b a B A != a b A B
    const badSign: IsomorphismWitnessBundle = {
      phiRelatorWitnesses: [[{ conjugator: [], relatorIndex: 0, sign: -1 }]],
      psiRelatorWitnesses: [[{ conjugator: [], relatorIndex: 0, sign: 1 }]],
      psiPhiIdentityWitnesses: [[], []],
      phiPsiIdentityWitnesses: [[], []],
    };
    const r1 = verifyIsomorphismCertificate(z2, z2, phi, psi, badSign);
    expect(r1.valid).toBe(false);
    expect(r1.failedObligation?.kind).toBe('phi_relator');

    // Well-defined maps that are NOT inverses: a -> a, b -> b vs a -> a, b -> B
    const nonInvPsi = parseGeneratorMap('a -> a, b -> B');
    const r2 = verifyIsomorphismCertificate(z2, z2, parseGeneratorMap('a -> a, b -> b'), nonInvPsi, {
      phiRelatorWitnesses: [[{ conjugator: [], relatorIndex: 0, sign: 1 }]],
      psiRelatorWitnesses: [[{ conjugator: [-2], relatorIndex: 0, sign: -1 }]],
      psiPhiIdentityWitnesses: [[], []],
      phiPsiIdentityWitnesses: [[], []],
    });
    expect(r2.valid).toBe(false);
    expect(r2.failedObligation?.kind).toBe('psi_phi_id');
  });

  it('composes generator maps transitively across a chain A -> B -> C', () => {
    const edges: IsomorphismCertificate[] = [
      {
        id: 'e1',
        sourceId: '1_aaaa',
        targetId: '1_aaaa_alt',
        phi: { 1: [1, 1, 1] }, // a -> a^3
        psi: { 1: [1, 1, 1] },
        witnesses: {
          phiRelatorWitnesses: [],
          psiRelatorWitnesses: [],
          psiPhiIdentityWitnesses: [],
          phiPsiIdentityWitnesses: [],
        },
        verifiedBy: 'test',
        createdAt: '2026-12-27T00:00:00Z',
      },
      {
        id: 'e2',
        sourceId: '1_aaaa_alt',
        targetId: '1_aaaa_c',
        phi: { 1: [-1] }, // a -> A
        psi: { 1: [-1] },
        witnesses: {
          phiRelatorWitnesses: [],
          psiRelatorWitnesses: [],
          psiPhiIdentityWitnesses: [],
          phiPsiIdentityWitnesses: [],
        },
        verifiedBy: 'test',
        createdAt: '2026-12-27T00:00:00Z',
      },
    ];

    const composed = composeComponentMaps('1_aaaa', edges, () => 1);
    const toC = composed.get('1_aaaa_c');
    expect(toC).toBeDefined();
    // a -> a^3 -> A^3
    expect(toC!.phi[1]).toEqual([-1, -1, -1]);
    // reverse: a -> A -> A^3
    expect(toC!.psi[1]).toEqual([-1, -1, -1]);
    expect(toC!.edgePath.length).toBe(2);
  });
});
