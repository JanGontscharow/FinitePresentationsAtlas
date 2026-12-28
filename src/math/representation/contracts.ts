/**
 * Signed integer letter representation matching FinitePresentations.jl:
 * +1 = a, -1 = A (a^-1), +2 = b, -2 = B (b^-1), ..., +27 = a1, -27 = A1, etc.
 */
export type SignedWord = readonly number[];

export interface RawPresentation {
  /** Positive generator indices (e.g. [1, 2] for a, b). May be empty for the trivial group. */
  generators: number[];
  /** Relator words over the generators. */
  relators: SignedWord[];
}

export interface PartitionSpec {
  /** Exact generator rank r >= 1 for connected partition enumeration. */
  maxgen: number;
  /** Positive relator lengths (will be normalized to descending order), e.g. [4, 2]. */
  partition: number[];
}

export interface StandardComponent {
  /** URL-safe standard component ID, e.g. "1" (Z) or "2_aabb_aa". */
  id: string;
  /** Number of generators in this connected component (r >= 1). */
  rank: number;
  /** Total relator length in this component. */
  totalLength: number;
  /** Descending (relatorLength, multiplicity) pairs. */
  partition: [number, number][];
  /** Standard relators over generators 1..rank. */
  relators: SignedWord[];
}

export interface StandardPresentation {
  /**
   * Deterministic URL-safe standard ID:
   * - "0" for the trivial group
   * - "<compId>" for a single connected component (e.g. "2_abAB" or "1")
   * - "<c1>~<c2>..." for a free product of sorted standard components
   */
  id: string;
  isTrivial: boolean;
  isConnected: boolean;
  components: StandardComponent[];
  /** Total number of generators across all components. */
  rank: number;
  /** Total relator length across all components. */
  totalLength: number;
}

/**
 * Maps each positive generator index (1..rank) of the source presentation
 * to a word in the target presentation's generators.
 */
export type GeneratorMap = Record<number, SignedWord>;

export interface EliminatedAbbreviation {
  generator: number;
  replacement: SignedWord;
}

export interface StandardizationResult {
  standard: StandardPresentation;
  /**
   * Explicit generator map from the user's input generators to the flattened
   * standard presentation's generators (1..standard.rank).
   */
  toStandard: GeneratorMap;
  /**
   * Explicit generator map from the flattened standard presentation's generators
   * (1..standard.rank) back to the user's input generators.
   */
  fromStandard: GeneratorMap;
  eliminatedAbbreviations: EliminatedAbbreviation[];
  /**
   * Optional deterministic conjugate-product witness bundle proving
   * (toStandard, fromStandard) is an isomorphism between the raw input
   * presentation and the flattened standard presentation.
   */
  witnesses?: IsomorphismWitnessBundle;
}

export interface ConjugateFactor {
  /** Conjugating word u_i in F(targetGenerators). */
  conjugator: SignedWord;
  /** 0-based index j into the target presentation's flattened relators. */
  relatorIndex: number;
  /** Sign epsilon_i in {+1, -1}. */
  sign: 1 | -1;
}

/**
 * Algebraic van Kampen diagram witness proving a word w equals 1 in F(Y)/<<S>>:
 *   w =_{F(Y)} prod_i (u_i * s_{j_i}^{epsilon_i} * u_i^{-1})
 */
export type ConjugateProductWitness = ConjugateFactor[];

export interface IsomorphismWitnessBundle {
  /** For each flattened relator r_i in source: proves phi(r_i) = 1 in target. */
  phiRelatorWitnesses: ConjugateProductWitness[];
  /** For each flattened relator s_j in target: proves psi(s_j) = 1 in source. */
  psiRelatorWitnesses: ConjugateProductWitness[];
  /** For each generator x_k in source: proves psi(phi(x_k)) * x_k^-1 = 1 in source. */
  psiPhiIdentityWitnesses: ConjugateProductWitness[];
  /** For each generator y_l in target: proves phi(psi(y_l)) * y_l^-1 = 1 in target. */
  phiPsiIdentityWitnesses: ConjugateProductWitness[];
}

export interface IsomorphismCertificate {
  id: string;
  sourceId: string;
  targetId: string;
  phi: GeneratorMap;
  psi: GeneratorMap;
  witnesses: IsomorphismWitnessBundle;
  verifiedBy: string;
  createdAt: string;
  note?: string;
}

export type ObligationKind =
  | 'phi_relator'
  | 'psi_relator'
  | 'psi_phi_id'
  | 'phi_psi_id';

export interface FailedObligation {
  kind: ObligationKind;
  index: number;
  expectedWord: SignedWord;
  actualWord: SignedWord;
}

export interface VerificationResult {
  valid: boolean;
  status: 'verified' | 'invalid' | 'timeout';
  error?: string;
  failedObligation?: FailedObligation;
  /** Populated when the auto-prover synthesizes a verified witness bundle. */
  witnesses?: IsomorphismWitnessBundle;
}

export type InvariantTruth = 'ProvenTrue' | 'ProvenFalse' | 'Unknown';

export interface InvariantRecord {
  property: string;
  status: InvariantTruth;
  value?: string;
  proofMethod?: string;
  proofRef?: string;
}

export interface EnumerateResult {
  items: StandardPresentation[];
  hasMore: boolean;
  estimatedUpperBound: number;
  blockedByGuardrail: boolean;
  guardrailReason?: string;
}

export interface VerifyOptions {
  maxRules?: number;
  timeoutMs?: number;
}

/**
 * The 4 strict modular contracts separating UI from mathematical implementations.
 */
export interface AtlasMathEngine {
  standardize(presentation: RawPresentation): StandardizationResult;

  enumerate(
    spec: PartitionSpec,
    offset: number,
    limit: number
  ): Promise<EnumerateResult>;

  verifyIsomorphism(
    source: StandardPresentation,
    target: StandardPresentation,
    phi: GeneratorMap,
    psi: GeneratorMap,
    witnesses?: IsomorphismWitnessBundle,
    options?: VerifyOptions
  ): Promise<VerificationResult>;

  computeInvariants(
    presentation: StandardPresentation
  ): Promise<InvariantRecord[]>;
}
