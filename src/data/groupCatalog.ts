import { intToSubscript, intToSuperscript } from '../math/representation/alphabet';

export interface GroupCatalogEntry {
  /** Clean, non-redundant mathematical alias (plain text). */
  alias: string;
  /** Optional structured subscript rendering when Unicode lacks a subscript glyph (e.g. D∞). */
  aliasSubscript?: { base: string; sub: string; suffix?: string };
  /** Standard textbook presentation (shown when Textbook form is toggled in Class Representatives mode). */
  textbook?: string;
}

const STATIC_GROUP_CATALOG: Record<string, GroupCatalogEntry> = {
  '0': {
    alias: '{1}',
    textbook: '⟨ | ⟩',
  },
  '1': {
    alias: 'ℤ',
    textbook: '⟨a | ⟩',
  },
  '2_abAB': {
    alias: 'ℤ²',
    textbook: '⟨a, b | [a, b] = 1⟩',
  },
  '2_aabb': {
    alias: 'Klein bottle',
    textbook: '⟨a, b | aba⁻¹ = b⁻¹⟩',
  },
  '1_aa~1_aa': {
    alias: 'D∞',
    aliasSubscript: { base: 'D', sub: '∞' },
    textbook: '⟨s, t | s² = t² = 1⟩',
  },
  '1_aa~1_aaa': {
    alias: 'PSL₂(ℤ)',
    textbook: '⟨s, t | s² = t³ = 1⟩',
  },
  '2_aabAB': {
    alias: 'BS(1, 2)',
    textbook: '⟨a, b | bab⁻¹ = a²⟩',
  },
  '2_aaabb': {
    alias: 'B₃',
    textbook: '⟨a, b | aba = bab⟩',
  },
  '2_abAB_aa_bb': {
    alias: 'V₄',
    textbook: '⟨a, b | a² = b² = [a, b] = 1⟩',
  },
  '2_abaB_abAb': {
    alias: 'Q₈',
    textbook: '⟨i, j | i⁴ = 1, i² = j², jij⁻¹ = i⁻¹⟩',
  },
  '2_aaaa_aabb_abaB': {
    alias: 'Q₈',
    textbook: '⟨i, j | i⁴ = 1, i² = j², jij⁻¹ = i⁻¹⟩',
  },
  '2_abab_aaa_bb': {
    alias: 'S₃',
    textbook: '⟨r, s | r³ = s² = (rs)² = 1⟩',
  },
  '2_aaaa_abab_bb': {
    alias: 'D₄',
    textbook: '⟨r, s | r⁴ = s² = (rs)² = 1⟩',
  },
  '2_ababab_aaa_bb': {
    alias: 'A₄',
    textbook: '⟨a, b | a³ = b² = (ab)³ = 1⟩',
  },
  '2_ababababab_aaa_bb': {
    alias: 'A₅',
    textbook: '⟨a, b | a³ = b² = (ab)⁵ = 1⟩',
  },
};

/**
 * Looks up a clean alias & textbook presentation for a canonical representative ID.
 * Recognizes infinite families (finite cyclic ℤ/nℤ, free groups F_r) dynamically
 * in addition to curated well-known groups. Returns null for unnamed classes.
 */
export function lookupGroupCatalog(repId: string): GroupCatalogEntry | null {
  const direct = STATIC_GROUP_CATALOG[repId];
  if (direct) return direct;

  // Finite cyclic group ℤ/nℤ: standard ID "1_aa...a" (n >= 2)
  if (/^1_a{2,}$/.test(repId)) {
    const n = repId.length - 2;
    return {
      alias: `ℤ/${n}ℤ`,
      textbook: `⟨a | a${intToSuperscript(n)} = 1⟩`,
    };
  }

  // Free group F_r (r >= 2): standard ID "1~1~...~1"
  if (/^1(~1)+$/.test(repId)) {
    const r = (repId.length + 1) / 2;
    const gens = Array.from({ length: r }, (_, i) =>
      String.fromCharCode(97 + i)
    ).join(', ');
    return {
      alias: `F${intToSubscript(r)}`,
      textbook: `⟨${gens} | ⟩`,
    };
  }

  return null;
}
