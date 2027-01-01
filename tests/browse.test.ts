import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lookupGroupCatalog } from '../src/data/groupCatalog';
import { decodeStandardId } from '../src/math/representation/standardId';
import {
  StaticJsonGraphStore,
  type ConnectionsFileSchema,
} from '../src/storage/staticJsonStore';
import {
  compileBrowseFilter,
  matchesBrowseFilter,
  resolveJumpPresentationInput,
} from '../src/workers/browseFilter';

const connectionsData = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public/data/connections.json'), 'utf8')
) as ConnectionsFileSchema;

describe('Group Catalog (Aliases & Textbook Forms)', () => {
  it('returns clean non-redundant aliases and textbook forms for named classes', () => {
    expect(lookupGroupCatalog('0')).toEqual({ alias: '{1}', textbook: '⟨ | ⟩' });
    expect(lookupGroupCatalog('1')).toEqual({ alias: 'ℤ', textbook: '⟨a | ⟩' });
    expect(lookupGroupCatalog('1~1')).toEqual({ alias: 'F₂', textbook: '⟨a, b | ⟩' });
    expect(lookupGroupCatalog('1_aa')).toEqual({
      alias: 'ℤ/2ℤ',
      textbook: '⟨a | a² = 1⟩',
    });
    expect(lookupGroupCatalog('1_aaaaaaa')).toEqual({
      alias: 'ℤ/7ℤ',
      textbook: '⟨a | a⁷ = 1⟩',
    });
    const dinf = lookupGroupCatalog('1_aa~1_aa');
    expect(dinf?.alias).toBe('D∞');
    expect(dinf?.aliasSubscript).toEqual({ base: 'D', sub: '∞' });
    expect(dinf?.textbook).toBe('⟨s, t | s² = t² = 1⟩');
  });

  it('returns null for unnamed classes (never placeholder text)', () => {
    expect(lookupGroupCatalog('2_aaaa_aabb')).toBeNull();
    expect(lookupGroupCatalog('2_aabABBAb')).toBeNull();
    expect(lookupGroupCatalog('1~3_aabbcc')).toBeNull();
  });

  it('generates composite aliases from free-product factors when all factors are named', () => {
    expect(lookupGroupCatalog('1~1_aa')).toEqual({ alias: 'ℤ ∗ ℤ/2ℤ' });
    expect(lookupGroupCatalog('1~1_aaa')).toEqual({ alias: 'ℤ ∗ ℤ/3ℤ' });
    expect(lookupGroupCatalog('1~1~1_aa')).toEqual({ alias: 'F₂ ∗ ℤ/2ℤ' });
    expect(lookupGroupCatalog('1~1~1~1_aa')).toEqual({ alias: 'F₃ ∗ ℤ/2ℤ' });
    expect(lookupGroupCatalog('1~1_aa~1_aa')).toEqual({ alias: 'ℤ ∗ ℤ/2ℤ ∗ ℤ/2ℤ' });
    expect(lookupGroupCatalog('1_aa~1_aaaa')).toEqual({ alias: 'ℤ/2ℤ ∗ ℤ/4ℤ' });
    expect(lookupGroupCatalog('1_aa~2_abAB')).toEqual({ alias: 'ℤ/2ℤ ∗ ℤ²' });
    expect(lookupGroupCatalog('1~2_aaabb')).toEqual({ alias: 'ℤ ∗ B₃' });
    expect(lookupGroupCatalog('1~2_aabAB')).toEqual({ alias: 'ℤ ∗ BS(1, 2)' });
    expect(lookupGroupCatalog('1~1~2_aabb')).toEqual({ alias: 'F₂ ∗ Klein bottle' });
    // Direct curated free-product aliases still win over factor composition
    expect(lookupGroupCatalog('1_aa~1_aa')?.alias).toBe('D∞');
    expect(lookupGroupCatalog('1_aa~1_aaa')?.alias).toBe('PSL₂(ℤ)');
  });
});

describe('BrowseClassIndex & Free-Product Connected Fallback', () => {
  it('maps free-product classes to canonical rep when ON and earliest connected member when OFF', () => {
    const store = new StaticJsonGraphStore({
      initialData: connectionsData,
      enableLocalStorage: false,
    });
    const idx = store.getBrowseClassIndex();

    // D∞ canonical rep is 1_aa~1_aa; connected members include 2_aabb_aa & 2_abab_aa
    expect(idx.knownFreeProductRepIds).toContain('1_aa~1_aa');
    expect(idx.repByMemberId.get('2_abab_aa')).toBe('1_aa~1_aa');
    const dinfConnRep = idx.connectedRepByMemberId.get('2_abab_aa');
    expect(dinfConnRep).toBeDefined();
    expect(dinfConnRep!.includes('~')).toBe(false);
    // Every connected member of D∞ shares the same connected representative
    expect(idx.connectedRepByMemberId.get('2_aabb_aa')).toBe(dinfConnRep);

    // F₂ canonical rep is 1~1; connected members fall back to a single connected rep
    expect(idx.knownFreeProductRepIds).toContain('1~1');
    const f2Members = idx.membersByRepId.get('1~1') ?? [];
    expect(f2Members.length).toBeGreaterThan(5);
    const f2Connected = f2Members.filter((m) => !m.includes('~'));
    const f2ConnRep = idx.connectedRepByMemberId.get(f2Connected[0]);
    expect(f2ConnRep).toBeDefined();
    expect(f2ConnRep!.includes('~')).toBe(false);
    for (const m of f2Connected) {
      expect(idx.connectedRepByMemberId.get(m)).toBe(f2ConnRep);
    }
  });
});

describe('Property-Subset Browse Filtering', () => {
  it('evaluates explicit-subset clauses, skipIds, and merged class verdicts', () => {
    const store = new StaticJsonGraphStore({
      initialData: connectionsData,
      enableLocalStorage: false,
    });
    const idx = store.getBrowseClassIndex();
    const known = idx.getKnownVerdictsForProperties(['finite', 'abelian', 'trivial']);

    // Filter: Finite in {ProvenTrue}, Abelian in {ProvenFalse} -> should match S₃ (2_abab_aaa_bb)
    const compiled = compileBrowseFilter({
      mode: 'property_subsets',
      propertyFilters: [
        { property: 'finite', allowed: ['ProvenTrue'] },
        { property: 'abelian', allowed: ['ProvenFalse'] },
      ],
      knownVerdictsByProp: known,
      skipIds: ['2_ababab_aa_bb'],
    });

    expect(matchesBrowseFilter(decodeStandardId('2_abab_aaa_bb'), compiled).pass).toBe(
      true
    );
    // Skipped non-representative member of S₃ is excluded in Class Representatives mode
    expect(matchesBrowseFilter(decodeStandardId('2_ababab_aa_bb'), compiled).pass).toBe(
      false
    );
    // Abelian finite group ℤ/2ℤ fails abelian=False
    expect(matchesBrowseFilter(decodeStandardId('1_aa'), compiled).pass).toBe(false);
    // Infinite group ℤ fails finite=True
    expect(matchesBrowseFilter(decodeStandardId('1'), compiled).pass).toBe(false);

    // Unknown-inclusive subset: Finite in {ProvenTrue, Unknown}
    const trueOrUnknown = compileBrowseFilter({
      mode: 'property_subsets',
      propertyFilters: [
        { property: 'finite', allowed: ['ProvenTrue', 'Unknown'] },
      ],
      knownVerdictsByProp: known,
    });
    expect(matchesBrowseFilter(decodeStandardId('1_aa'), trueOrUnknown).pass).toBe(true);
    expect(matchesBrowseFilter(decodeStandardId('1'), trueOrUnknown).pass).toBe(false);
  });
});

describe('Jump-to Presentation / ID Resolution', () => {
  it('resolves both standard IDs and free-form presentations to canonical StandardPresentation', () => {
    expect(resolveJumpPresentationInput('0').id).toBe('0');
    expect(resolveJumpPresentationInput('1').id).toBe('1');
    expect(resolveJumpPresentationInput('1~1').id).toBe('1~1');
    expect(resolveJumpPresentationInput('1_aa~1_aa').id).toBe('1_aa~1_aa');
    expect(resolveJumpPresentationInput('2_abaBAB').id).toBe('2_abaBAB');

    // Free-form presentation syntax
    expect(resolveJumpPresentationInput('a, b | aba = bab').id).toBe('2_abaBAB');
    expect(resolveJumpPresentationInput('a, b | [a, b]').id).toBe('2_abAB');
    expect(resolveJumpPresentationInput('a, b | a^2, b^2').id).toBe('1_aa~1_aa');
    expect(resolveJumpPresentationInput('a | a').id).toBe('0');

    expect(() => resolveJumpPresentationInput('   ')).toThrow();
  });
});
