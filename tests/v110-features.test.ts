import { describe, expect, it } from 'vitest';
import type { Collection, WishItem } from '../src/lib/types';
import { computePollMovement, rankTopCards } from '../src/lib/top25';
import { buildShopHuntList } from '../src/lib/shop-hunt';

function makeSet(id: string, name: string, setCode: string, cards: Array<{ id: string; name: string; number: string; rarity: string; price: number | null; owned: boolean }>): Collection {
  return {
    id,
    name,
    kind: 'set',
    source: 'manual',
    setCode,
    cardsLoaded: true,
    updatedAt: '2026-12-19T00:00:00.000Z',
    cards: cards.map((c) => ({ ...c })),
  };
}

describe('CFB Top 25 Poll rankings & movement', () => {
  it('ranks owned cards descending by value and splits #26-#30 into Also Receiving Votes', () => {
    const cards = Array.from({ length: 30 }, (_, i) => ({
      id: `c${i + 1}`,
      name: `Card ${i + 1}`,
      number: `PSV-EN${String(i + 1).padStart(3, '0')}`,
      rarity: 'Secret Rare',
      price: (i + 1) * 10,
      owned: true,
    }));
    const col = makeSet('psv', "Pharaoh's Servant", 'PSV', cards);
    const ranked = rankTopCards([col], 30);
    expect(ranked).toHaveLength(30);
    expect(ranked[0].name).toBe('Card 30');
    expect(ranked[0].value).toBe(300);

    const poll = computePollMovement(ranked, []);
    expect(poll.top25).toHaveLength(25);
    expect(poll.alsoReceivingVotes).toHaveLength(5);
    expect(poll.alsoReceivingVotes[0].rank).toBe(26);
    expect(poll.top25[0].move).toBe('steady');
  });

  it('tracks up, down, steady, and NEW movement against previous poll snapshot', () => {
    const col = makeSet('lob', 'Legend of Blue Eyes White Dragon', 'LOB', [
      { id: '1', name: 'Blue-Eyes White Dragon', number: 'LOB-001', rarity: 'Ultra Rare', price: 250, owned: true },
      { id: '2', name: 'Dark Magician', number: 'LOB-005', rarity: 'Ultra Rare', price: 120, owned: true },
      { id: '3', name: 'Red-Eyes Black Dragon', number: 'LOB-070', rarity: 'Ultra Rare', price: 90, owned: true },
      { id: '4', name: 'Exodia the Forbidden One', number: 'LOB-124', rarity: 'Ultra Rare', price: 60, owned: true },
    ]);
    const ranked = rankTopCards([col], 30);
    const keys = ranked.map((r) => r.key);
    // Previous order: #1 Dark Magician, #2 Blue-Eyes, #3 Exodia (Red-Eyes was unranked -> NEW)
    const prev = [keys[1], keys[0], keys[3]];
    const poll = computePollMovement(ranked, prev);
    expect(poll.top25[0].move).toBe('up');
    expect(poll.top25[0].delta).toBe(1);
    expect(poll.top25[0].prevRank).toBe(2);

    expect(poll.top25[1].move).toBe('down');
    expect(poll.top25[1].delta).toBe(1);
    expect(poll.top25[1].prevRank).toBe(1);

    expect(poll.top25[2].move).toBe('new');
    expect(poll.top25[2].prevRank).toBeNull();

    expect(poll.top25[3].move).toBe('down');
    expect(poll.top25[3].delta).toBe(1);
  });
});

describe('Shop Hunt filtering', () => {
  it('returns unowned cards from started sets under the price cap sorted cheapest first', () => {
    const started = makeSet('psv', "Pharaoh's Servant", 'PSV', [
      { id: '1', name: 'Jinzo', number: 'PSV-000', rarity: 'Secret Rare', price: 45, owned: true },
      { id: '2', name: 'Dust Tornado', number: 'PSV-011', rarity: 'Super Rare', price: 3.5, owned: false },
      { id: '3', name: 'Gravity Bind', number: 'PSV-073', rarity: 'Rare', price: 0.75, owned: false },
      { id: '4', name: 'Call of the Haunted', number: 'PSV-012', rarity: 'Ultra Rare', price: 14, owned: false },
    ]);
    const unstarted = makeSet('mrd', 'Metal Raiders', 'MRD', [
      { id: '5', name: 'Kuriboh', number: 'MRD-071', rarity: 'Super Rare', price: 2.0, owned: false },
    ]);

    const under5 = buildShopHuntList([started, unstarted], [], {
      maxPrice: 5,
      scope: 'started',
      era: 'all',
      setId: '',
      query: '',
    });
    expect(under5.map((r) => r.name)).toEqual(['Gravity Bind', 'Dust Tornado']);

    const wish: WishItem[] = [
      { id: 'w1', name: 'Mirror Force', setCode: 'MRD', rarity: 'Ultra Rare', edition: 'any', target: 8, addedAt: '2026-12-19', updatedAt: '2026-12-19' },
      { id: 'w2', name: 'Chaos Emperor Dragon', setCode: 'IOC', rarity: 'Secret Rare', edition: 'any', target: 40, addedAt: '2026-12-19', updatedAt: '2026-12-19' },
    ];
    const wishUnder10 = buildShopHuntList([started], wish, {
      maxPrice: 10,
      scope: 'wishlist',
      era: 'all',
      setId: '',
      query: '',
    });
    expect(wishUnder10.map((r) => r.name)).toEqual(['Mirror Force']);
  });
});
