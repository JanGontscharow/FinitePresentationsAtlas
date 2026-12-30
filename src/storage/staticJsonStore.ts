import { letterToString, stringToLetter, wordToAscii } from '../math/representation/alphabet';
import { decodeStandardId } from '../math/representation/standardId';
import type {
  ConjugateProductWitness,
  GeneratorMap,
  InvariantRecord,
  IsomorphismCertificate,
  IsomorphismWitnessBundle,
} from '../math/representation/contracts';
import {
  applyStructuralImplications,
  computeAbelianization,
  computeDecidableInvariants,
  detectInvariantConflicts,
  mergeHomCountValues,
} from '../math/invariants/invariants';
import { parseWord } from '../math/representation/parser';
import { comparePresentationSimplicity } from '../math/isomorphism/tietzeSimplify';
import { StringUnionFind } from '../math/graph/unionFind';
import {
  composeComponentMaps,
  verifyIsomorphismCertificate,
} from '../math/isomorphism/verifyCertificate';
import type {
  AddEdgeResult,
  BrowseClassIndex,
  ComponentView,
  GraphStats,
  GraphStore,
  PropertyVerdict,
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

export function formatConnectionsJson(data: ConnectionsFileSchema): string {
  const formatWitnessGroup = (
    name: string,
    rows: SerializedConjugateFactor[][]
  ): string => {
    if (rows.length === 0) {
      return `        ${JSON.stringify(name)}: []`;
    }
    const rowLines = rows.map((row) => `          ${JSON.stringify(row)}`);
    return `        ${JSON.stringify(name)}: [\n${rowLines.join(',\n')}\n        ]`;
  };

  const formatEdge = (edge: SerializedEdge): string => {
    const fields: string[] = [
      `      "id": ${JSON.stringify(edge.id)}`,
      `      "sourceId": ${JSON.stringify(edge.sourceId)}`,
      `      "targetId": ${JSON.stringify(edge.targetId)}`,
      `      "phi": ${JSON.stringify(edge.phi)}`,
      `      "psi": ${JSON.stringify(edge.psi)}`,
      [
        `      "witnesses": {`,
        [
          formatWitnessGroup(
            'phiRelatorWitnesses',
            edge.witnesses.phiRelatorWitnesses
          ),
          formatWitnessGroup(
            'psiRelatorWitnesses',
            edge.witnesses.psiRelatorWitnesses
          ),
          formatWitnessGroup(
            'psiPhiIdentityWitnesses',
            edge.witnesses.psiPhiIdentityWitnesses
          ),
          formatWitnessGroup(
            'phiPsiIdentityWitnesses',
            edge.witnesses.phiPsiIdentityWitnesses
          ),
        ].join(',\n'),
        `      }`,
      ].join('\n'),
      `      "verifiedBy": ${JSON.stringify(edge.verifiedBy)}`,
      `      "createdAt": ${JSON.stringify(edge.createdAt)}`,
    ];
    if (edge.note !== undefined) {
      fields.push(`      "note": ${JSON.stringify(edge.note)}`);
    }
    return `    {\n${fields.join(',\n')}\n    }`;
  };

  const topFields: string[] = [
    `  "schemaVersion": ${JSON.stringify(data.schemaVersion)}`,
    data.edges.length === 0
      ? `  "edges": []`
      : `  "edges": [\n${data.edges.map(formatEdge).join(',\n')}\n  ]`,
  ];

  if (data.invariants !== undefined) {
    const invEntries = Object.entries(data.invariants);
    if (invEntries.length === 0) {
      topFields.push(`  "invariants": {}`);
    } else {
      const invBlocks = invEntries.map(([id, records]) => {
        if (records.length === 0) {
          return `    ${JSON.stringify(id)}: []`;
        }
        const recLines = records.map((rec) => `      ${JSON.stringify(rec)}`);
        return `    ${JSON.stringify(id)}: [\n${recLines.join(',\n')}\n    ]`;
      });
      topFields.push(`  "invariants": {\n${invBlocks.join(',\n')}\n  }`);
    }
  }

  return `{\n${topFields.join(',\n')}\n}\n`;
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

function compareStandardIdSimplicity(a: string, b: string): number {
  return comparePresentationSimplicity(decodeStandardId(a), decodeStandardId(b));
}

export function getFlatPartition(id: string): number[] {
  const sp = decodeStandardId(id);
  const lengths: number[] = [];
  for (const comp of sp.components) {
    for (const rel of comp.relators) {
      lengths.push(rel.length);
    }
  }
  lengths.sort((a, b) => b - a);
  return lengths;
}

export function comparePartitionsGlobal(
  pa: readonly number[],
  pb: readonly number[]
): number {
  if (pa.length !== pb.length) return pa.length - pb.length;
  for (let i = 0; i < pa.length; i++) {
    if (pa[i] !== pb[i]) return pb[i] - pa[i];
  }
  return 0;
}

export function compareStandardIdGlobalOrder(a: string, b: string): number {
  const pa = decodeStandardId(a);
  const pb = decodeStandardId(b);
  if (pa.totalLength !== pb.totalLength) return pa.totalLength - pb.totalLength;
  if (pa.rank !== pb.rank) return pa.rank - pb.rank;
  const partCmp = comparePartitionsGlobal(getFlatPartition(a), getFlatPartition(b));
  if (partCmp !== 0) return partCmp;
  return a < b ? -1 : a > b ? 1 : 0;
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
  private componentInvariantCache = new Map<string, InvariantRecord[]>();
  private browseClassIndexCache: BrowseClassIndex | null = null;
  private componentsByRoot = new Map<string, string[]>();
  private edgesByRoot = new Map<string, IsomorphismCertificate[]>();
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
      const src = decodeStandardId(cert.sourceId);
      const tgt = decodeStandardId(cert.targetId);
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
        const src = decodeStandardId(cert.sourceId);
        const tgt = decodeStandardId(cert.targetId);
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
    this.componentInvariantCache.clear();
    this.browseClassIndexCache = null;
    this.componentsByRoot.clear();
    this.edgesByRoot.clear();
    this.uf = new StringUnionFind();
    const allEdges = this.listAllEdges();
    for (const edge of allEdges) {
      this.uf.ensure(edge.sourceId);
      this.uf.ensure(edge.targetId);
      this.uf.union(edge.sourceId, edge.targetId);
    }
    const comps = this.uf.getComponents();
    for (const [root, members] of comps.entries()) {
      this.componentsByRoot.set(root, members.slice().sort(compareStandardIdSimplicity));
    }
    for (const edge of allEdges) {
      const root = this.uf.find(edge.sourceId);
      let list = this.edgesByRoot.get(root);
      if (!list) {
        list = [];
        this.edgesByRoot.set(root, list);
      }
      list.push(edge);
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
    if (memberIds.length === 0) return [];
    const cacheKey = memberIds[0];
    const cached = this.componentInvariantCache.get(cacheKey);
    if (cached) return cached;

    const byProp = new Map<string, InvariantRecord>();
    const mergeRecord = (rec: InvariantRecord): void => {
      const existing = byProp.get(rec.property);
      if (!existing || existing.status === 'Unknown') {
        byProp.set(rec.property, rec);
      } else if (
        rec.property === 'hom_counts' &&
        existing.status === 'ProvenTrue' &&
        rec.status === 'ProvenTrue' &&
        existing.value &&
        rec.value
      ) {
        byProp.set(rec.property, {
          ...existing,
          value: mergeHomCountValues(existing.value, rec.value),
        });
      }
    };

    // Compute decidable invariants on the simplest standard representative (minimum rank,
    // which yields the richest set of rank-gated invariants and avoids O(|component|) work).
    const rep = decodeStandardId(memberIds[0]);
    for (const rec of computeDecidableInvariants(rep)) {
      mergeRecord(rec);
    }

    // Merge any explicit stored invariants attached to any member of the component
    let mergedStored = false;
    for (const id of memberIds) {
      const extra = this.storedInvariants.get(id);
      if (!extra) continue;
      mergedStored = true;
      for (const rec of extra) {
        mergeRecord(rec);
      }
    }

    // Re-run deterministic structural implication closure after merging stored/seeded facts
    // (e.g., seeded `finite` or `abelian` unlocks `hyperbolic`, `cat0`, `residually_finite`, etc.)
    if (mergedStored) {
      applyStructuralImplications(byProp, computeAbelianization(rep));
    }

    const result = Array.from(byProp.values());
    this.componentInvariantCache.set(cacheKey, result);
    return result;
  }

  async getComponent(standardId: string): Promise<ComponentView> {
    await this.load();
    const root = this.uf.find(standardId);
    const cachedMembers = this.componentsByRoot.get(root);
    const memberIds = cachedMembers ?? [standardId];
    const componentEdges = this.edgesByRoot.get(root) ?? [];
    const directEdges = componentEdges.filter(
      (e) => e.sourceId === standardId || e.targetId === standardId
    );
    const composedMaps =
      componentEdges.length === 0
        ? new Map()
        : composeComponentMaps(
            standardId,
            componentEdges,
            (id) => decodeStandardId(id).rank
          );
    const invariants = this.collectComponentInvariants(memberIds);

    return {
      componentId: memberIds[0],
      standardRepresentativeId: memberIds[0],
      memberIds,
      directEdges,
      componentEdges,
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
    const source = decodeStandardId(certificate.sourceId);
    const target = decodeStandardId(certificate.targetId);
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

      const members =
        this.componentsByRoot.get(root) ??
        (comps.get(root) ?? [id]).slice().sort(compareStandardIdSimplicity);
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

  getBrowseClassIndex(): BrowseClassIndex {
    if (this.browseClassIndexCache) {
      return this.browseClassIndexCache;
    }

    const repByMemberId = new Map<string, string>();
    const connectedRepByMemberId = new Map<string, string>();
    const membersByRepId = new Map<string, readonly string[]>();
    const fpIdSet = new Set<string>();
    const fpRepIdSet = new Set<string>();

    for (const members of this.componentsByRoot.values()) {
      if (members.length === 0) continue;
      const repId = members[0];
      membersByRepId.set(repId, members);
      if (repId.includes('~')) {
        fpRepIdSet.add(repId);
      }

      const connectedMembers = members.filter((m) => !m.includes('~'));
      let connectedRepId: string | null = null;
      if (!repId.includes('~')) {
        connectedRepId = repId;
      } else if (connectedMembers.length > 0) {
        connectedMembers.sort(compareStandardIdGlobalOrder);
        connectedRepId = connectedMembers[0];
      }

      for (const m of members) {
        repByMemberId.set(m, repId);
        if (m.includes('~')) {
          fpIdSet.add(m);
        } else if (connectedRepId) {
          connectedRepByMemberId.set(m, connectedRepId);
        }
      }
    }

    // Also include any free-product IDs referenced only in storedInvariants
    for (const id of this.storedInvariants.keys()) {
      if (id.includes('~')) {
        fpIdSet.add(id);
        if (!repByMemberId.has(id)) {
          fpRepIdSet.add(id);
        }
      }
    }

    const knownFreeProductIds = Array.from(fpIdSet).sort(compareStandardIdGlobalOrder);
    const knownFreeProductRepIds = Array.from(fpRepIdSet).sort(
      compareStandardIdGlobalOrder
    );

    const getInvariantsSync = (standardId: string): InvariantRecord[] => {
      const root = this.uf.find(standardId);
      const cachedMembers = this.componentsByRoot.get(root);
      const memberIds = cachedMembers ?? [standardId];
      return this.collectComponentInvariants(memberIds);
    };

    const getKnownVerdictsForProperties = (
      properties: readonly string[]
    ): Record<string, Record<string, PropertyVerdict>> => {
      const out: Record<string, Record<string, PropertyVerdict>> = {};
      for (const prop of properties) {
        out[prop] = {};
      }
      if (properties.length === 0) return out;

      const checkedRoots = new Set<string>();
      const knownIds = new Set<string>(this.storedInvariants.keys());
      for (const e of this.listAllEdges()) {
        knownIds.add(e.sourceId);
        knownIds.add(e.targetId);
      }

      for (const id of knownIds) {
        const root = this.uf.find(id);
        if (checkedRoots.has(root)) continue;
        checkedRoots.add(root);

        const members = this.componentsByRoot.get(root) ?? [id];
        const invs = this.collectComponentInvariants(members);
        const byProp = new Map<string, PropertyVerdict>();
        for (const rec of invs) {
          byProp.set(rec.property, rec.status);
        }
        for (const prop of properties) {
          const verdict: PropertyVerdict = byProp.get(prop) ?? 'Unknown';
          for (const m of members) {
            out[prop][m] = verdict;
          }
        }
      }
      return out;
    };

    this.browseClassIndexCache = {
      repByMemberId,
      connectedRepByMemberId,
      membersByRepId,
      knownFreeProductIds,
      knownFreeProductRepIds,
      getInvariantsSync,
      getKnownVerdictsForProperties,
    };
    return this.browseClassIndexCache;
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
