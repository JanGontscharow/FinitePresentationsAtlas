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

export type PropertyVerdict = 'ProvenTrue' | 'ProvenFalse' | 'Unknown';

export interface BrowseClassIndex {
  /** Maps any member ID in a known merged class to its canonical representative ID. */
  repByMemberId: ReadonlyMap<string, string>;
  /**
   * Maps any connected member ID in a known merged class to its connected representative ID
   * (canonical rep if connected, otherwise earliest connected member in global enumeration order).
   */
  connectedRepByMemberId: ReadonlyMap<string, string>;
  /** Maps canonical representative ID to all known member IDs (sorted by simplicity). */
  membersByRepId: ReadonlyMap<string, readonly string[]>;
  /** All known non-enumerated free-product standard IDs (`~`), sorted in global enumeration order. */
  knownFreeProductIds: readonly string[];
  /** Known free-product standard IDs that are canonical representatives of their class. */
  knownFreeProductRepIds: readonly string[];
  /** Synchronous lookup of merged-class invariants (or decidable invariants for singletons). */
  getInvariantsSync(standardId: string): InvariantRecord[];
  /**
   * Returns a plain object mapping `property -> { memberId -> verdict }` for every presentation
   * participating in a known merged class or stored invariant entry (for Web Worker filtering).
   */
  getKnownVerdictsForProperties(
    properties: readonly string[]
  ): Record<string, Record<string, PropertyVerdict>>;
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
  /** Synchronous snapshot of merged isomorphism classes and known free-product IDs for Browse streaming. */
  getBrowseClassIndex(): BrowseClassIndex;
}
