import { letterToString, stringToLetter, wordToAscii } from '../math/alphabet';
import { decodeCanonicalId } from '../math/canonicalId';
import type {
  ConjugateProductWitness,
  GeneratorMap,
  InvariantRecord,
  IsomorphismCertificate,
  IsomorphismWitnessBundle,
} from '../math/contracts';
import {
  computeDecidableInvariants,
  detectInvariantConflicts,
} from '../math/invariants';
import { parseWord } from '../math/parser';
import { StringUnionFind } from '../math/unionFind';
import {
  composeComponentMaps,
  verifyIsomorphismCertificate,
} from '../math/verifyCertificate';
import type {
  AddEdgeResult,
  ComponentView,
  GraphStats,
  GraphStore,
} from './graphStore';

export interface SerializedConjugateFactor {
  conjugator: string;
  relatorIndex: number;
  sign: 1 | -1;
}

export interface SerializedWitnessBundle {
  phiRelatorWitnesses: SerializedConjugateFactor[][];
  psiRelatorWitnesses: SerializedConjugateFactor[][];
  psiPhiIdentityWitnesses: SerializedConjugateFactor[][];
  phiPsiIdentityWitnesses: SerializedConjugateFactor[][];
}

export interface SerializedEdge {
  id: string;
  sourceId: string;
  targetId: string;
  phi: Record<string, string>;
  psi: Record<string, string>;
  witnesses: SerializedWitnessBundle;
  verifiedBy: string;
  createdAt: string;
  note?: string;
}

export interface ConnectionsFileSchema {
  schemaVersion: number;
  edges: SerializedEdge[];
  invariants?: Record<string, InvariantRecord[]>;
}

const LOCAL_STORAGE_KEY = 'fp_atlas_local_edges_v1';

export function serializeGeneratorMap(map: GeneratorMap): Record<string, string> {
  const out: Record<string, string> = {};
  const keys = Object.keys(map)
    .map(Number)
    .sort((a, b) => a - b);
  for (const g of keys) {
    out[letterToString(g, false)] = wordToAscii(map[g]);
  }
  return out;
}

export function deserializeGeneratorMap(raw: Record<string, string>): GeneratorMap {
  const out: GeneratorMap = {};
  for (const [k, v] of Object.entries(raw)) {
    const gen = stringToLetter(k);
    out[gen] = v === '' ? [] : parseWord(v);
  }
  return out;
}

function serializeWitness(w: ConjugateProductWitness): SerializedConjugateFactor[] {
  return w.map((f) => ({
    conjugator: wordToAscii(f.conjugator),
    relatorIndex: f.relatorIndex,
    sign: f.sign,
  }));
}

function deserializeWitness(raw: SerializedConjugateFactor[]): ConjugateProductWitness {
  return raw.map((f) => ({
    conjugator: f.conjugator === '' ? [] : parseWord(f.conjugator),
    relatorIndex: f.relatorIndex,
    sign: f.sign,
  }));
}

export function serializeCertificate(cert: IsomorphismCertificate): SerializedEdge {
  return {
    id: cert.id,
    sourceId: cert.sourceId,
    targetId: cert.targetId,
    phi: serializeGeneratorMap(cert.phi),
    psi: serializeGeneratorMap(cert.psi),
    witnesses: {
      phiRelatorWitnesses: cert.witnesses.phiRelatorWitnesses.map(serializeWitness),
      psiRelatorWitnesses: cert.witnesses.psiRelatorWitnesses.map(serializeWitness),
      psiPhiIdentityWitnesses:
        cert.witnesses.psiPhiIdentityWitnesses.map(serializeWitness),
      phiPsiIdentityWitnesses:
        cert.witnesses.phiPsiIdentityWitnesses.map(serializeWitness),
    },
    verifiedBy: cert.verifiedBy,
    createdAt: cert.createdAt,
    note: cert.note,
  };
}

export function deserializeCertificate(raw: SerializedEdge): IsomorphismCertificate {
  const witnesses: IsomorphismWitnessBundle = {
    phiRelatorWitnesses: raw.witnesses.phiRelatorWitnesses.map(deserializeWitness),
    psiRelatorWitnesses: raw.witnesses.psiRelatorWitnesses.map(deserializeWitness),
    psiPhiIdentityWitnesses:
      raw.witnesses.psiPhiIdentityWitnesses.map(deserializeWitness),
    phiPsiIdentityWitnesses:
      raw.witnesses.phiPsiIdentityWitnesses.map(deserializeWitness),
  };
  return {
    id: raw.id,
    sourceId: raw.sourceId,
    targetId: raw.targetId,
    phi: deserializeGeneratorMap(raw.phi),
    psi: deserializeGeneratorMap(raw.psi),
    witnesses,
    verifiedBy: raw.verifiedBy,
    createdAt: raw.createdAt,
    note: raw.note,
  };
}

function compareCanonicalIdSimplicity(a: string, b: string): number {
  const pa = decodeCanonicalId(a);
  const pb = decodeCanonicalId(b);
  if (pa.rank !== pb.rank) return pa.rank - pb.rank;
  if (pa.totalLength !== pb.totalLength) return pa.totalLength - pb.totalLength;
  return a.localeCompare(b);
}

function getBaseUrl(): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
    return metaEnv?.BASE_URL ?? '/';
  } catch {
    return '/';
  }
}

export class StaticJsonGraphStore implements GraphStore {
  private staticEdges: IsomorphismCertificate[] = [];
  private localEdges: IsomorphismCertificate[] = [];
  private storedInvariants = new Map<string, InvariantRecord[]>();
  private uf = new StringUnionFind();
  private loaded = false;
  private readonly fetcher?: () => Promise<ConnectionsFileSchema>;
  private readonly enableLocalStorage: boolean;

  constructor(options?: {
    initialData?: ConnectionsFileSchema;
    fetcher?: () => Promise<ConnectionsFileSchema>;
    enableLocalStorage?: boolean;
  }) {
    this.fetcher = options?.fetcher;
    this.enableLocalStorage = options?.enableLocalStorage ?? true;
    if (options?.initialData) {
      this.ingestStaticData(options.initialData);
      this.loaded = true;
    }
  }

  private ingestStaticData(data: ConnectionsFileSchema): void {
    this.staticEdges = [];
    this.storedInvariants.clear();
    if (data.invariants) {
      for (const [id, recs] of Object.entries(data.invariants)) {
        this.storedInvariants.set(id, recs);
      }
    }
    for (const rawEdge of data.edges ?? []) {
      const cert = deserializeCertificate(rawEdge);
      // Enforce soundness invariant even when loading static JSON
      const src = decodeCanonicalId(cert.sourceId);
      const tgt = decodeCanonicalId(cert.targetId);
      const check = verifyIsomorphismCertificate(
        src,
        tgt,
        cert.phi,
        cert.psi,
        cert.witnesses
      );
      if (check.valid) {
        this.staticEdges.push(cert);
      }
    }
    this.rebuildUnionFind();
  }

  private loadLocalStorage(): void {
    if (!this.enableLocalStorage || typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as SerializedEdge[];
      const verified: IsomorphismCertificate[] = [];
      for (const item of parsed) {
        const cert = deserializeCertificate(item);
        const src = decodeCanonicalId(cert.sourceId);
        const tgt = decodeCanonicalId(cert.targetId);
        if (
          verifyIsomorphismCertificate(src, tgt, cert.phi, cert.psi, cert.witnesses)
            .valid
        ) {
          verified.push(cert);
        }
      }
      this.localEdges = verified;
    } catch {
      this.localEdges = [];
    }
  }

  private saveLocalStorage(): void {
    if (!this.enableLocalStorage || typeof localStorage === 'undefined') return;
    try {
      const serialized = this.localEdges.map(serializeCertificate);
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(serialized));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }

  private rebuildUnionFind(): void {
    this.uf = new StringUnionFind();
    for (const edge of this.listAllEdges()) {
      this.uf.ensure(edge.sourceId);
      this.uf.ensure(edge.targetId);
      this.uf.union(edge.sourceId, edge.targetId);
    }
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loadLocalStorage();
    try {
      let data: ConnectionsFileSchema;
      if (this.fetcher) {
        data = await this.fetcher();
      } else if (typeof fetch === 'function') {
        const res = await fetch(`${getBaseUrl()}data/connections.json`);
        if (res.ok) {
          data = (await res.json()) as ConnectionsFileSchema;
        } else {
          data = { schemaVersion: 1, edges: [] };
        }
      } else {
        data = { schemaVersion: 1, edges: [] };
      }
      this.ingestStaticData(data);
    } catch {
      this.rebuildUnionFind();
    }
    this.loaded = true;
  }

  private collectComponentInvariants(memberIds: readonly string[]): InvariantRecord[] {
    const byProp = new Map<string, InvariantRecord>();
    for (const id of memberIds) {
      const decidable = computeDecidableInvariants(decodeCanonicalId(id));
      for (const rec of decidable) {
        if (!byProp.has(rec.property) || byProp.get(rec.property)!.status === 'Unknown') {
          byProp.set(rec.property, rec);
        }
      }
      const extra = this.storedInvariants.get(id) ?? [];
      for (const rec of extra) {
        if (!byProp.has(rec.property) || byProp.get(rec.property)!.status === 'Unknown') {
          byProp.set(rec.property, rec);
        }
      }
    }
    return Array.from(byProp.values());
  }

  async getComponent(canonicalId: string): Promise<ComponentView> {
    await this.load();
    const allEdges = this.listAllEdges();
    const root = this.uf.find(canonicalId);
    const components = this.uf.getComponents();
    const rawMembers = components.get(root) ?? [canonicalId];
    const memberSet = new Set(rawMembers);
    memberSet.add(canonicalId);
    const memberIds = Array.from(memberSet).sort(compareCanonicalIdSimplicity);

    const componentEdges = allEdges.filter(
      (e) => memberSet.has(e.sourceId) && memberSet.has(e.targetId)
    );
    const directEdges = componentEdges.filter(
      (e) => e.sourceId === canonicalId || e.targetId === canonicalId
    );
    const composedMaps = composeComponentMaps(
      canonicalId,
      componentEdges,
      (id) => decodeCanonicalId(id).rank
    );
    const invariants = this.collectComponentInvariants(memberIds);

    return {
      componentId: memberIds[0],
      canonicalRepresentativeId: memberIds[0],
      memberIds,
      directEdges,
      composedMaps,
      invariants,
    };
  }

  async addEdge(
    certificate: IsomorphismCertificate,
    options?: { allowConflicts?: boolean }
  ): Promise<AddEdgeResult> {
    await this.load();

    // 1) Mandatory deterministic certificate verification
    const source = decodeCanonicalId(certificate.sourceId);
    const target = decodeCanonicalId(certificate.targetId);
    const verification = verifyIsomorphismCertificate(
      source,
      target,
      certificate.phi,
      certificate.psi,
      certificate.witnesses
    );
    if (!verification.valid) {
      return {
        added: false,
        error: verification.error ?? 'Certificate failed deterministic verification',
        conflicts: [],
      };
    }

    // 2) Pre-merge invariant conflict guard
    const srcComp = await this.getComponent(certificate.sourceId);
    const tgtComp = await this.getComponent(certificate.targetId);
    const conflicts = detectInvariantConflicts(srcComp.invariants, tgtComp.invariants);
    if (conflicts.length > 0 && !options?.allowConflicts) {
      return {
        added: false,
        error: 'Invariant conflict detected between source and target components',
        conflicts,
      };
    }

    this.localEdges.push(certificate);
    this.saveLocalStorage();
    this.rebuildUnionFind();
    return { added: true, conflicts };
  }

  async removeLocalEdge(edgeId: string): Promise<void> {
    await this.load();
    this.localEdges = this.localEdges.filter((e) => e.id !== edgeId);
    this.saveLocalStorage();
    this.rebuildUnionFind();
  }

  isLocalEdge(edgeId: string): boolean {
    return this.localEdges.some((e) => e.id === edgeId);
  }

  listAllEdges(): IsomorphismCertificate[] {
    return [...this.staticEdges, ...this.localEdges];
  }

  listLocalEdges(): IsomorphismCertificate[] {
    return this.localEdges.slice();
  }

  exportLocalEdgesJson(): string {
    return JSON.stringify(
      {
        schemaVersion: 1,
        edges: this.localEdges.map(serializeCertificate),
      },
      null,
      2
    );
  }

  getStats(): GraphStats {
    const comps = this.uf.getComponents();
    let nonTrivialClasses = 0;
    let knownPresentations = 0;
    for (const members of comps.values()) {
      knownPresentations += members.length;
      if (members.length > 1) nonTrivialClasses++;
    }
    return {
      totalEdges: this.staticEdges.length + this.localEdges.length,
      staticEdges: this.staticEdges.length,
      localEdges: this.localEdges.length,
      knownPresentations,
      nonTrivialClasses,
    };
  }

  listIdsWithProvenInvariant(
    property: string,
    status: 'ProvenTrue' | 'ProvenFalse'
  ): string[] {
    const matching = new Set<string>();
    const checkedRoots = new Set<string>();

    // Check all presentations participating in edges or storedInvariants
    const allKnownIds = new Set<string>(this.storedInvariants.keys());
    for (const e of this.listAllEdges()) {
      allKnownIds.add(e.sourceId);
      allKnownIds.add(e.targetId);
    }

    const comps = this.uf.getComponents();
    for (const id of allKnownIds) {
      const root = this.uf.find(id);
      if (checkedRoots.has(root)) continue;
      checkedRoots.add(root);

      const members = comps.get(root) ?? [id];
      const invs = this.collectComponentInvariants(members);
      if (invs.some((r) => r.property === property && r.status === status)) {
        for (const m of members) matching.add(m);
      }
    }

    if (property === 'trivial' && status === 'ProvenTrue') {
      matching.add('0');
    }

    return Array.from(matching);
  }
}

export function buildGitHubSubmissionUrl(
  edge: IsomorphismCertificate,
  repoSlug = 'FinitePresentationsAtlas'
): string {
  const title = `Isomorphism certificate: ${edge.sourceId} ≅ ${edge.targetId}`;
  const json = JSON.stringify(serializeCertificate(edge), null, 2);
  const body = [
    `### Verified Isomorphism Submission`,
    `- **Source**: \`${edge.sourceId}\``,
    `- **Target**: \`${edge.targetId}\``,
    edge.note ? `- **Note**: ${edge.note}` : '',
    '',
    '```json',
    json,
    '```',
  ]
    .filter(Boolean)
    .join('\n');

  const params = new URLSearchParams({ title, body });
  return `https://github.com/issues/new?repo=${encodeURIComponent(repoSlug)}&${params.toString()}`;
}

export const defaultGraphStore = new StaticJsonGraphStore();
