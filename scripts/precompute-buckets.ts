import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { autoProveIsomorphism } from '../src/math/isomorphism/autoProver';
import { flattenStandardPresentation } from '../src/math/representation/standardId';
import type { GeneratorMap, InvariantRecord, IsomorphismCertificate } from '../src/math/representation/contracts';
import {
  generatePresentationsOrderlyByPartition,
  integerPartitions,
} from '../src/math/enumeration/enumerate';
import { freelyReduce, substituteWord } from '../src/math/representation/freeGroup';
import { standardizePresentation } from '../src/math/enumeration/standardize';
import { parseGeneratorMap, parsePresentation } from '../src/math/representation/parser';
import {
  formatConnectionsJson,
  serializeCertificate,
  type ConnectionsFileSchema,
  type SerializedEdge,
} from '../src/storage/staticJsonStore';

/**
 * 1) Precomputes small static JSON partition buckets (total length <= 8, ranks 1..3)
 *    into public/data/precomputed/.
 * 2) Synthesizes and deterministically verifies starter isomorphism certificates
 *    into public/data/connections.json.
 */

const precomputedDir = resolve(process.cwd(), 'public/data/precomputed');
mkdirSync(precomputedDir, { recursive: true });

const manifest: { buckets: Record<string, { file: string; count: number }> } = {
  buckets: {},
};

let totalBuckets = 0;
let totalItems = 0;

for (let maxgen = 1; maxgen <= 3; maxgen++) {
  for (let totalLen = 2; totalLen <= 8; totalLen++) {
    for (const partition of integerPartitions(totalLen)) {
      if (partition.some((l) => l < 2)) continue;
      const ids: string[] = [];
      for (const comp of generatePresentationsOrderlyByPartition(partition, maxgen)) {
        ids.push(comp.id);
      }
      if (ids.length === 0) continue;

      const key = `r${maxgen}_p${partition.join('-')}`;
      const file = `${key}.json`;
      writeFileSync(
        resolve(precomputedDir, file),
        JSON.stringify({ maxgen, partition, count: ids.length, ids }),
        'utf8'
      );
      manifest.buckets[key] = { file, count: ids.length };
      totalBuckets++;
      totalItems += ids.length;
    }
  }
}

writeFileSync(
  resolve(precomputedDir, 'manifest.json'),
  JSON.stringify(manifest, null, 2),
  'utf8'
);
console.log(`Precomputed ${totalBuckets} buckets (${totalItems} presentations).`);

// Generate verified starter connections.json using our own proof-carrying auto-prover!
interface SeedSpec {
  id: string;
  source: string;
  target: string;
  phi: string;
  psi: string;
  note: string;
}

const seeds: SeedSpec[] = [
  {
    id: 'edge_s3_rot_inv',
    source: 'r, s | r^3, s^2, srsr',
    target: 'x, y | x^2, y^2, (xy)^3',
    phi: 'r -> xy, s -> x',
    psi: 'x -> s, y -> sr',
    note: 'Symmetric group S₃: rotation-reflection vs. Coxeter involution presentation',
  },
  {
    id: 'edge_d4_rot_inv',
    source: 'r, s | r^4, s^2, srsr',
    target: 'x, y | x^2, y^2, (xy)^4',
    phi: 'r -> xy, s -> x',
    psi: 'x -> s, y -> sr',
    note: 'Dihedral group D₄ (order 8): rotation-reflection vs. Coxeter presentation',
  },
  {
    id: 'edge_dinf_c2_star_c2',
    source: 'r, s | s^2, srsr',
    target: 's, t | s^2, t^2',
    phi: 'r -> st, s -> s',
    psi: 's -> s, t -> sr',
    note: 'Infinite dihedral group D∞ ≅ C₂ * C₂',
  },
  {
    id: 'edge_v4_alt',
    source: 'a, b | a^2, b^2, abAB',
    target: 'x, y | x^2, y^2, xyxy',
    phi: 'a -> x, b -> y',
    psi: 'x -> a, y -> b',
    note: 'Klein four-group V₄ ≅ C₂ × C₂',
  },
  {
    id: 'edge_c6_c2xc3',
    source: 'a | a^6',
    target: 'x, y | x^2, y^3, xyXY',
    phi: 'a -> xy',
    psi: 'x -> a^3, y -> a^4',
    note: 'Chinese Remainder Theorem: C₆ ≅ C₂ × C₃',
  },
  {
    id: 'edge_q8_two_rel',
    source: 'i, j | i^4, i^2J^2, jiJi',
    target: 'x, y | xyxY, yxyX',
    phi: 'i -> x, j -> y',
    psi: 'x -> i, y -> j',
    note: 'Quaternion group Q₈: standard vs. symmetric 2-relator presentation',
  },
  {
    id: 'edge_b3_trefoil',
    source: 'a, b | aba = bab',
    target: 'u, v | u^2 = v^3',
    phi: 'a -> Vu, b -> Uv^2',
    psi: 'u -> aba, v -> ab',
    note: 'Braid group B₃ (trefoil knot group): Artin vs. central presentation',
  },
  {
    id: 'edge_z2_redundant',
    source: 'a, b | abAB',
    target: 'x, y | x^2yXXY, xyXY',
    phi: 'a -> x, b -> xy',
    psi: 'x -> a, y -> Ab',
    note: 'Free abelian group ℤ²: change of basis with redundant relator',
  },
  {
    id: 'edge_f2_nielsen',
    source: 'a, b |',
    target: 'x, y |',
    phi: 'a -> x, b -> xy',
    psi: 'x -> a, y -> Ab',
    note: 'Non-trivial Nielsen automorphism of the rank-2 free group F₂',
  },
];

const verifiedEdges: IsomorphismCertificate[] = [];

for (const seed of seeds) {
  const stdS = standardizePresentation(parsePresentation(seed.source));
  const stdT = standardizePresentation(parsePresentation(seed.target));
  const rawPhi = parseGeneratorMap(seed.phi);
  const rawPsi = parseGeneratorMap(seed.psi);

  const flatS = flattenStandardPresentation(stdS.standard);
  const flatT = flattenStandardPresentation(stdT.standard);

  const stdPhi: GeneratorMap = {};
  for (const cg of flatS.generators) {
    stdPhi[cg] = freelyReduce(
      substituteWord(substituteWord(stdS.fromStandard[cg], rawPhi), stdT.toStandard)
    );
  }
  const stdPsi: GeneratorMap = {};
  for (const cg of flatT.generators) {
    stdPsi[cg] = freelyReduce(
      substituteWord(substituteWord(stdT.fromStandard[cg], rawPsi), stdS.toStandard)
    );
  }

  const res = autoProveIsomorphism(
    stdS.standard,
    stdT.standard,
    stdPhi,
    stdPsi,
    { timeoutMs: 12000, maxRules: 10000 }
  );
  if (!res.valid || !res.witnesses) {
    throw new Error(`Failed to prove starter seed ${seed.id}: ${res.error}`);
  }

  verifiedEdges.push({
    id: seed.id,
    sourceId: stdS.standard.id,
    targetId: stdT.standard.id,
    phi: stdPhi,
    psi: stdPsi,
    witnesses: res.witnesses,
    verifiedBy: 'proof-kb-v1',
    createdAt: '2026-12-27T20:00:00Z',
    note: seed.note,
  });
  console.log(`  Verified ${seed.id}: ${stdS.standard.id} ≅ ${stdT.standard.id}`);
}

const starterInvariants: Record<string, InvariantRecord[]> = {
  [standardizePresentation(parsePresentation('r, s | r^3, s^2, srsr')).standard.id]: [
    { property: 'finite', status: 'ProvenTrue', value: '6 (S₃)', proofMethod: 'classical_seed' },
    { property: 'abelian', status: 'ProvenFalse', value: 'Non-abelian', proofMethod: 'classical_seed' },
  ],
  [standardizePresentation(parsePresentation('r, s | r^4, s^2, srsr')).standard.id]: [
    { property: 'finite', status: 'ProvenTrue', value: '8 (D₄)', proofMethod: 'classical_seed' },
    { property: 'abelian', status: 'ProvenFalse', value: 'Non-abelian', proofMethod: 'classical_seed' },
  ],
  [standardizePresentation(parsePresentation('i, j | i^4, i^2J^2, jiJi')).standard.id]: [
    { property: 'finite', status: 'ProvenTrue', value: '8 (Q₈)', proofMethod: 'classical_seed' },
    { property: 'abelian', status: 'ProvenFalse', value: 'Non-abelian', proofMethod: 'classical_seed' },
  ],
  [standardizePresentation(parsePresentation('a | a^6')).standard.id]: [
    { property: 'finite', status: 'ProvenTrue', value: '6 (C₆)', proofMethod: 'classical_seed' },
    { property: 'abelian', status: 'ProvenTrue', value: 'Cyclic', proofMethod: 'classical_seed' },
  ],
  [standardizePresentation(parsePresentation('a, b | a^2, b^2, abAB')).standard.id]: [
    { property: 'finite', status: 'ProvenTrue', value: '4 (V₄)', proofMethod: 'classical_seed' },
    { property: 'abelian', status: 'ProvenTrue', value: 'Abelian', proofMethod: 'classical_seed' },
  ],
  [standardizePresentation(parsePresentation('a, b | abAB')).standard.id]: [
    { property: 'abelian', status: 'ProvenTrue', value: 'Free abelian ℤ²', proofMethod: 'classical_seed' },
  ],
  [standardizePresentation(parsePresentation('a, b | aba = bab')).standard.id]: [
    { property: 'abelian', status: 'ProvenFalse', value: 'Braid group B₃', proofMethod: 'classical_seed' },
  ],
};

const connectionsPath = resolve(process.cwd(), 'public/data/connections.json');
const resetEdges = process.argv.includes('--reset-edges');
const seedIdSet = new Set(verifiedEdges.map((e) => e.id));
let preservedEdges: SerializedEdge[] = [];

if (!resetEdges && existsSync(connectionsPath)) {
  try {
    const existing = JSON.parse(
      readFileSync(connectionsPath, 'utf8')
    ) as ConnectionsFileSchema;
    preservedEdges = (existing.edges ?? []).filter((e) => !seedIdSet.has(e.id));
  } catch {
    preservedEdges = [];
  }
}

const allSerializedEdges = [
  ...verifiedEdges.map(serializeCertificate),
  ...preservedEdges,
];

const connections: ConnectionsFileSchema = {
  schemaVersion: 1,
  edges: allSerializedEdges,
  invariants: starterInvariants,
};

writeFileSync(
  connectionsPath,
  formatConnectionsJson(connections),
  'utf8'
);
console.log(
  `Wrote public/data/connections.json with ${allSerializedEdges.length} verified edges (${verifiedEdges.length} starter + ${preservedEdges.length} preserved).`
);
