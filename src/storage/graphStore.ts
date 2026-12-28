import type {
  InvariantRecord,
  IsomorphismCertificate,
} from '../math/representation/contracts';
import type { InvariantConflict } from '../math/invariants/invariants';
import type { ComposedPathResult } from '../math/isomorphism/verifyCertificate';

export interface ComponentView {
  componentId: string;
  standardRepresentativeId: string;
  memberIds: string[];
  directEdges: IsomorphismCertificate[];
  /** All verified isomorphism edges connecting members within this equivalence class. */
  componentEdges: IsomorphismCertificate[];
  composedMaps: Map<string, ComposedPathResult>;
  invariants: InvariantRecord[];
}

export interface GraphStats {
  totalEdges: number;
  staticEdges: number;
  localEdges: number;
  knownPresentations: number;
  nonTrivialClasses: number;
}

export interface AddEdgeResult {
  added: boolean;
  error?: string;
  conflicts: InvariantConflict[];
}

/**
 * Abstract storage contract isolating the UI from Phase 1 static JSON
 * vs Phase 2 cloud SQL (Turso / Cloudflare D1 / Supabase).
 */
export interface GraphStore {
  load(): Promise<void>;
  getComponent(standardId: string): Promise<ComponentView>;
  addEdge(
    certificate: IsomorphismCertificate,
    options?: { allowConflicts?: boolean }
  ): Promise<AddEdgeResult>;
  removeLocalEdge(edgeId: string): Promise<void>;
  isLocalEdge(edgeId: string): boolean;
  listAllEdges(): IsomorphismCertificate[];
  listLocalEdges(): IsomorphismCertificate[];
  exportLocalEdgesJson(): string;
  getStats(): GraphStats;
  /** Returns all known presentation IDs whose equivalence class has a proven invariant matching (property, status). */
  listIdsWithProvenInvariant(
    property: string,
    status: 'ProvenTrue' | 'ProvenFalse'
  ): string[];
}
