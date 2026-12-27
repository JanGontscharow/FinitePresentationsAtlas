import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { autoProveIsomorphism } from '../src/math/autoProver';
import {
  decodeCanonicalId,
  flattenCanonicalPresentation,
} from '../src/math/canonicalId';
import type { GeneratorMap, IsomorphismCertificate } from '../src/math/contracts';
import { freelyReduce, substituteWord } from '../src/math/freeGroup';
import { normalizePresentation } from '../src/math/normalize';
import { parseGeneratorMap, parsePresentation } from '../src/math/parser';
import { verifyIsomorphismCertificate } from '../src/math/verifyCertificate';
import {
  deserializeCertificate,
  serializeCertificate,
  StaticJsonGraphStore,
  type ConnectionsFileSchema,
} from '../src/storage/staticJsonStore';

function makeCert(
  id: string,
  srcStr: string,
  tgtStr: string,
  phiStr: string,
  psiStr: string
): IsomorphismCertificate {
  const normS = normalizePresentation(parsePresentation(srcStr));
  const normT = normalizePresentation(parsePresentation(tgtStr));
  const rawPhi = parseGeneratorMap(phiStr);
  const rawPsi = parseGeneratorMap(psiStr);
  const flatS = flattenCanonicalPresentation(normS.canonical);
  const flatT = flattenCanonicalPresentation(normT.canonical);

  const phi: GeneratorMap = {};
  for (const cg of flatS.generators) {
    phi[cg] = freelyReduce(
      substituteWord(substituteWord(normS.fromCanonical[cg], rawPhi), normT.toCanonical)
    );
  }
  const psi: GeneratorMap = {};
  for (const cg of flatT.generators) {
    psi[cg] = freelyReduce(
      substituteWord(substituteWord(normT.fromCanonical[cg], rawPsi), normS.toCanonical)
    );
  }

  const res = autoProveIsomorphism(normS.canonical, normT.canonical, phi, psi, {
    timeoutMs: 5000,
    maxRules: 5000,
  });
  expect(res.valid).toBe(true);
  return {
    id,
    sourceId: normS.canonical.id,
    targetId: normT.canonical.id,
    phi,
    psi,
    witnesses: res.witnesses!,
    verifiedBy: 'test',
    createdAt: '2026-12-27T00:00:00Z',
  };
}

describe('StaticJsonGraphStore (Union-Find, Transitivity, Invariant Propagation)', () => {
  it('merges components, composes transitive maps, and propagates invariants', async () => {
    const cert1 = makeCert(
      'c1',
      'a, b | a^2, b^2, abAB',
      'x, y | x^2, y^2, xyxy',
      'a -> x, b -> y',
      'x -> a, y -> b'
    );

    const store = new StaticJsonGraphStore({
      initialData: {
        schemaVersion: 1,
        edges: [serializeCertificate(cert1)],
        invariants: {
          [cert1.sourceId]: [
            { property: 'finite', status: 'ProvenTrue', value: '4' },
          ],
        },
      },
      enableLocalStorage: false,
    });

    const comp = await store.getComponent(cert1.targetId);
    expect(comp.memberIds).toContain(cert1.sourceId);
    expect(comp.memberIds).toContain(cert1.targetId);
    expect(comp.composedMaps.has(cert1.sourceId)).toBe(true);
    // Invariant propagated from sourceId to targetId!
    expect(
      comp.invariants.some((r) => r.property === 'finite' && r.status === 'ProvenTrue')
    ).toBe(true);
  });

  it('rejects tampered certificates on addEdge', async () => {
    const cert = makeCert(
      'c_bad',
      'a, b | a^2, b^2, abAB',
      'x, y | x^2, y^2, xyxy',
      'a -> x, b -> y',
      'x -> a, y -> b'
    );
    // Tamper with a witness
    cert.witnesses.phiRelatorWitnesses[0] = [];
    const store = new StaticJsonGraphStore({
      initialData: { schemaVersion: 1, edges: [] },
      enableLocalStorage: false,
    });
    const res = await store.addEdge(cert);
    expect(res.added).toBe(false);
    expect(res.error).toBeDefined();
  });

  it('deterministically verifies every seeded edge in public/data/connections.json', () => {
    const filePath = resolve(process.cwd(), 'public/data/connections.json');
    const data = JSON.parse(readFileSync(filePath, 'utf8')) as ConnectionsFileSchema;
    expect(data.edges.length).toBeGreaterThanOrEqual(9);

    for (const rawEdge of data.edges) {
      const cert = deserializeCertificate(rawEdge);
      const src = decodeCanonicalId(cert.sourceId);
      const tgt = decodeCanonicalId(cert.targetId);
      const check = verifyIsomorphismCertificate(
        src,
        tgt,
        cert.phi,
        cert.psi,
        cert.witnesses
      );
      expect(check.valid, `Edge ${cert.id} failed: ${check.error}`).toBe(true);
    }
  });
});
