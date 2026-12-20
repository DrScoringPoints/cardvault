import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const src = (f: string) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');

describe('vc53 Beat nit: binder pockets under Price sort', () => {
  it('pockets mark art and price-sort state so CSS can lay them out', () => {
    const s = src('components/BinderView.tsx');
    expect(s).toContain("getCachedCardId(shown.card.name) ? ' has-art' : ''");
    expect(s).toContain("priceSort ? ' price-sorted' : ''");
  });
  it('price pill only renders when sorted by Price', () => {
    const s = src('components/BinderView.tsx');
    expect(s).toContain('{priceSort && <span className={"pocket-price mono pocket-sort-price"');
  });
  it('under Price sort the pill sits on the bottom row between Move and the info button', () => {
    const css = src('styles.css');
    const m = /\.pocket\.price-sorted \.pocket-price\.pocket-sort-price \{([^}]*)\}/.exec(css);
    expect(m).toBeTruthy();
    expect(m![1]).toMatch(/position: absolute/);
    expect(m![1]).toMatch(/bottom: 4px/);
    expect(m![1]).toMatch(/left: 48px/);
    expect(m![1]).toMatch(/right: 32px/);
  });
  it('art shrinks instead of the labels, and rarity wraps to at most 2 lines', () => {
    const css = src('styles.css');
    expect(css).toMatch(/\.pocket\.has-art \.pocket-name \{ display: none; \}/);
    expect(css).toMatch(/\.pocket \.pocket-art \{[^}]*flex: 0 1 64px;[^}]*min-height: 34px/);
    expect(css).toMatch(/\.pocket \.pocket-sub:not\(\.mono\) \{[^}]*-webkit-line-clamp: 2/);
  });
});
