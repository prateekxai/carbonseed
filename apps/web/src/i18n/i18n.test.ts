import { describe, expect, it } from 'vitest';
import { PRICING, WHY_NOW } from '../config/site';
import { en } from './en';
import { hi } from './hi';
import { PRIVACY, TERMS } from './legal';

type Node = unknown;

function walk(a: Node, b: Node, path: string, problems: string[]) {
  if (typeof a === 'string') {
    if (typeof b !== 'string' || b.trim() === '') problems.push(`${path}: missing Hindi string`);
    return;
  }
  if (typeof a === 'function') {
    if (typeof b !== 'function') problems.push(`${path}: missing Hindi function`);
    return;
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || b.length !== a.length) {
      problems.push(`${path}: array length differs`);
      return;
    }
    a.forEach((v, i) => walk(v, b[i], `${path}[${i}]`, problems));
    return;
  }
  if (a && typeof a === 'object') {
    for (const k of Object.keys(a)) walk((a as Record<string, Node>)[k], (b as Record<string, Node>)?.[k], `${path}.${k}`, problems);
  }
}

describe('i18n', () => {
  it('Hindi dictionary has every English key, with the same array lengths', () => {
    const problems: string[] = [];
    walk(en, hi, 'dict', problems);
    expect(problems).toEqual([]);
  });

  it('keeps product terms in English inside Hindi strings', () => {
    const all = JSON.stringify(hi);
    for (const term of ['CBAM', 'Tally', 'BRSR', 'CN code']) expect(all).toContain(term);
  });

  it('config and legal text are bilingual', () => {
    for (const f of WHY_NOW) expect(f.text.hi.length).toBeGreaterThan(10);
    for (const p of PRICING) for (const feat of p.features) expect(feat.hi.length).toBeGreaterThan(3);
    expect(PRIVACY.hi.sections.length).toBe(PRIVACY.en.sections.length);
    expect(TERMS.hi.sections.length).toBe(TERMS.en.sections.length);
  });

  it('Why now lists exactly the five sourced facts', () => {
    expect(WHY_NOW).toHaveLength(5);
    for (const f of WHY_NOW) expect(f.url).toMatch(/^https:\/\//);
  });
});
