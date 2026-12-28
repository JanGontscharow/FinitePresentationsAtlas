import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { autoProveIsomorphism } from '../src/math/isomorphism/autoProver';
import {
  decodeStandardId,
  flattenStandardPresentation,
} from '../src/math/representation/standardId';
import type { GeneratorMap, IsomorphismCertificate } from '../src/math/representation/contracts';
import { freelyReduce, substituteWord } from '../src/math/representation/freeGroup';
import { standardizePresentation } from '../src/math/enumeration/standardize';
import { parseGeneratorMap, parsePresentation } from '../src/math/representation/parser';
import { verifyIsomorphismCertificate } from '../src/math/isomorphism/verifyCertificate';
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
  const stdS = standardizePresentation(parsePresentation(srcStr));
  const stdT = standardizePresentation(parsePresentation(tgtStr));
  const rawPhi = parseGeneratorMap(phiStr);
  const rawPsi = parseGeneratorMap(psiStr);
  const flatS = flattenStandardPresentation(stdS.standard);
  const flatT = flattenStandardPresentation(stdT.standard);

  const phi: GeneratorMap = {};
  for (const cg of flatS.generators) {
    phi[cg] = freelyReduce(
      substituteWord(substituteWord(stdS.fromStandard[cg], rawPhi), stdT.toStandard)
    );
  }
  const psi: GeneratorMap = {};
  for (const cg of flatT.generators) {
    psi[cg] = freelyReduce(
      substituteWord(substituteWord(stdT.fromStandard[cg], rawPsi), stdS.toStandard)
    );
  }

  const res = autoProveIsomorphism(stdS.standard, stdT.standard, phi, psi, {
    timeoutMs: 5000,
    maxRules: 5000,
  });
  expect(res.valid).toBe(true);
  return {
    id,
    sourceId: stdS.standard.id,
    targetId: stdT.standard.id,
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
      const src = decodeStandardId(cert.sourceId);
      const tgt = decodeStandardId(cert.targetId);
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
