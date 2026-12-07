import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADD_BOX_FLOWS, restoreAddBox } from '../src/lib/stay-in-add-box';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('stay in the add-card box after a pick', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('restores the viewport and focuses the add search without scrolling to it', () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    Object.defineProperty(globalThis, 'scrollTo', { value: scrollTo, configurable: true });
    Object.defineProperty(globalThis, 'scrollY', { value: 640, configurable: true });
    const focus = vi.fn();
    const input = { focus } as unknown as HTMLInputElement;
    restoreAddBox(input, 420);
    expect(scrollTo).toHaveBeenCalledWith(0, 420);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    const scrollAfterFocus = scrollTo.mock.invocationCallOrder[scrollTo.mock.calls.length - 1];
    const lastFocus = focus.mock.invocationCallOrder[0];
    expect(scrollAfterFocus).toBeGreaterThan(lastFocus);
  });

  it('wires the helper into every add-card flow (binder, set, wishlist, box check, card-page wishlist)', () => {
    for (const [flow, file] of Object.entries(ADD_BOX_FLOWS)) {
      const src = readFileSync(join(root, file), 'utf8');
      expect(src, flow).toMatch(/useStayInAddBox/);
      expect(src, flow).toMatch(/addBox\.stay/);
    }
    const collection = readFileSync(join(root, 'src/components/CollectionView.tsx'), 'utf8');
    expect(collection).toMatch(/addBox\.stay\(\{ focus: true \}\)/);
    expect(collection).not.toMatch(/setAdding\(''\);\s*setHits\(\[\]\)/);
    const picker = readFileSync(join(root, 'src/components/CardPicker.tsx'), 'utf8');
    expect(picker).not.toMatch(/setQ\(''\)/);
    const box = readFileSync(join(root, 'src/components/BoxCheck.tsx'), 'utf8');
    expect(box).not.toMatch(/setQ\(''\)/);
  });

  it('does not invent an add-card box on Search or Portfolio', () => {
    const search = readFileSync(join(root, 'src/components/CardSearch.tsx'), 'utf8');
    const portfolio = readFileSync(join(root, 'src/components/Portfolio.tsx'), 'utf8');
    expect(search).not.toMatch(/Add a card/);
    expect(portfolio).not.toMatch(/Add a card/);
    expect(search).not.toMatch(/addCard|addHit|CardPicker/);
    expect(portfolio).not.toMatch(/CardPicker|addHit/);
  });
});
