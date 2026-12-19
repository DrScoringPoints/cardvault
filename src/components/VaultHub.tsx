import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/useStore';
import { buildEraDrawers, type VaultEraId } from '../lib/vault-eras';
import { VAULT_CORRIDOR_FPV_URL, VAULT_DRAWER_OPEN_URL } from '../lib/vault-art-assets';
import { useVaultAudio } from '../lib/vault-audio';
import { go } from '../lib/useHash';

type PlaqueId =
  | 'collections'
  | 'binders'
  | 'shop-hunt'
  | 'top25'
  | 'portfolio'
  | 'scanner'
  | 'wishlists'
  | 'settings';

interface PlaqueHotspot {
  id: PlaqueId;
  label: string;
  left: string;
  top: string;
  width: string;
  height: string;
  wall: 'left' | 'center' | 'right';
}

const PLAQUES: PlaqueHotspot[] = [
  // Left wall safety-deposit drawers
  { id: 'collections', label: 'Collections', left: '1.5%', top: '25.5%', width: '18.5%', height: '13%', wall: 'left' },
  { id: 'binders', label: 'Binders', left: '1.5%', top: '42.5%', width: '18.5%', height: '10.5%', wall: 'left' },
  { id: 'shop-hunt', label: 'Shop Hunt', left: '1.5%', top: '57.5%', width: '18.5%', height: '12.5%', wall: 'left' },
  // Center back safe doors
  { id: 'top25', label: 'Top 25 Poll', left: '35.5%', top: '24%', width: '33%', height: '13%', wall: 'center' },
  { id: 'portfolio', label: 'Portfolio', left: '35.5%', top: '38%', width: '33%', height: '13.5%', wall: 'center' },
  { id: 'scanner', label: 'Card Scanner', left: '35.5%', top: '53%', width: '33%', height: '14.5%', wall: 'center' },
  // Right wall safety-deposit drawers
  { id: 'wishlists', label: 'Wishlists', left: '81%', top: '26%', width: '18%', height: '12.5%', wall: 'right' },
  { id: 'settings', label: 'Settings', left: '81%', top: '43%', width: '18%', height: '10.5%', wall: 'right' },
];

/** Exact diegetic hitboxes over the 4 physical metallic divider tabs on vault-drawer-open.webp */
const DRAWER_MAIN_TABS: Array<{
  id: VaultEraId;
  label: string;
  left: string;
  top: string;
  width: string;
  height: string;
}> = [
  { id: 'started', label: 'My Started Sets', left: '12%', top: '44.5%', width: '26%', height: '6.5%' },
  { id: 'dm', label: 'Duel Monsters', left: '20%', top: '49%', width: '25%', height: '6.5%' },
  { id: 'gx', label: 'GX', left: '28%', top: '53%', width: '25%', height: '6.5%' },
  { id: '5ds', label: "5D's", left: '36%', top: '56.5%', width: '26%', height: '11%' },
];

const DRAWER_EXTRA_ERAS: Array<{ id: VaultEraId; short: string; label: string }> = [
  { id: 'zexal', short: 'ZEXAL', label: 'ZEXAL' },
  { id: 'arcv', short: 'ARC-V', label: 'ARC-V' },
  { id: 'vrains', short: 'VRAINS', label: 'VRAINS' },
  { id: 'modern', short: 'MODERN', label: 'Modern' },
  { id: 'other', short: 'OTHER', label: 'Other & Custom' },
];

type TransitionState =
  | null
  | { kind: 'drawer-pop'; label: string }
  | { kind: 'folder-open'; label: string; subtitle: string };

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function VaultHub({ onReplayIntro }: { onNew?: () => void; onReplayIntro: () => void }) {
  const { state } = useStore();
  const { enabled: audioOn, toggle: toggleAudio, playUnlock, playFlip } = useVaultAudio();
  const [activePlaque, setActivePlaque] = useState<PlaqueId | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [transition, setTransition] = useState<TransitionState>(null);
  const timerRef = useRef<number>(0);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const eraCounts = useMemo(() => {
    const map = new Map<VaultEraId, number>();
    for (const d of buildEraDrawers(state.data.collections)) {
      map.set(d.era.id, d.collections.length);
    }
    return map;
  }, [state.data.collections]);

  const navigateWithTransition = (
    next: TransitionState,
    action: () => void,
    ms: number,
  ) => {
    window.clearTimeout(timerRef.current);
    if (prefersReducedMotion()) {
      action();
      return;
    }
    setTransition(next);
    timerRef.current = window.setTimeout(() => {
      // Navigate first and drop the cover only after the next view has painted (two frames),
      // so there is never an uncovered frame between the cover and the destination.
      action();
      requestAnimationFrame(() => requestAnimationFrame(() => {
        setTransition(null);
        setActivePlaque(null);
        setDrawerOpen(false);
      }));
    }, ms);
  };

  const handlePlaqueTap = (plaque: PlaqueHotspot) => {
    if (transition) return;
    setActivePlaque(plaque.id);
    playUnlock();

    if (plaque.id === 'collections') {
      setDrawerOpen(true);
      return;
    }

    if (plaque.id === 'binders') {
      playFlip();
      navigateWithTransition(
        { kind: 'folder-open', label: 'Vault Binders', subtitle: 'Opening Stitched-Leather Binder…' },
        () => go('/binders'),
        270,
      );
      return;
    }

    const routes: Record<Exclude<PlaqueId, 'collections' | 'binders'>, () => void> = {
      'shop-hunt': () => go('/shop-hunt'),
      top25: () => go('/top25'),
      portfolio: () => go('/portfolio'),
      scanner: () => {
        if (window.CardVaultScanner) {
          window.CardVaultScanner.open('', 0);
        } else {
          go('/search');
        }
      },
      wishlists: () => go('/wishlist'),
      settings: () => go('/data'),
    };

    navigateWithTransition(
      { kind: 'drawer-pop', label: plaque.label },
      routes[plaque.id],
      260,
    );
  };

  const handleEraSelect = (eraId: VaultEraId, eraLabel: string) => {
    if (transition) return;
    playFlip();
    // Keep the open drawer on screen under the opaque transition cover. Closing it here exposed the
    // corridor behind the cover while it faded in, which read as a split-second flash.
    navigateWithTransition(
      { kind: 'folder-open', label: eraLabel, subtitle: 'Opening Chibi Collector Case…' },
      () => go(`/collections?era=${eraId}`),
      260,
    );
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    setActivePlaque(null);
  };

  return (
    <div className="vault-fpv-root">
      {/* Blurred full-bleed ambient corridor backdrop */}
      <img
        src={drawerOpen ? VAULT_DRAWER_OPEN_URL : VAULT_CORRIDOR_FPV_URL}
        alt=""
        aria-hidden="true"
        className="vault-fpv-ambient"
        decoding="async"
      />

      {/* First-Person Safety-Deposit Vault Corridor */}
      <div className={`vault-corridor-stage ${drawerOpen ? 'is-dimmed' : ''}`}>
        <img
          src={VAULT_CORRIDOR_FPV_URL}
          alt="First-person view inside the CardVault safety-deposit vault corridor"
          className="vault-corridor-img"
          decoding="async"
        />

        {PLAQUES.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`vault-plaque-hitbox wall-${p.wall} ${activePlaque === p.id ? 'is-active' : ''}`}
            style={{ left: p.left, top: p.top, width: p.width, height: p.height }}
            aria-label={p.label}
            data-plaque={p.id}
            onClick={() => handlePlaqueTap(p)}
          />
        ))}
      </div>

      {/* Discreet corner controls */}
      {!drawerOpen && (
        <div className="vault-corner-controls">
          <button
            type="button"
            className={`vault-corner-icon ${audioOn ? 'is-on' : ''}`}
            onClick={toggleAudio}
            aria-label={audioOn ? 'Mute vault audio' : 'Unmute vault audio'}
            title={audioOn ? 'Mute vault audio' : 'Play vault music & SFX'}
          >
            {audioOn ? '🔊' : '🔇'}
          </button>
          <button
            type="button"
            className="vault-corner-icon"
            onClick={() => { playUnlock(); onReplayIntro(); }}
            aria-label="Replay Buster Blader walk-in"
            title="Replay Buster Blader walk-in"
          >
            ↻
          </button>
        </div>
      )}

      {/* REAL Unobstructed Open Brushed-Steel Safety-Deposit Drawer for COLLECTIONS */}
      {drawerOpen && (
        <div
          className="vault-open-drawer-screen"
          role="dialog"
          aria-modal="true"
          aria-label="Open Collections Safety-Deposit Drawer"
        >
          <div className="vault-open-drawer-stage">
            <img
              src={VAULT_DRAWER_OPEN_URL}
              alt="Open brushed-steel Collections safety-deposit vault drawer"
              className="vault-corridor-img"
              decoding="async"
            />

            {/* Subtle engraved brass return tab at top-left */}
            <button
              type="button"
              className="vault-brass-return-tab"
              onClick={closeDrawer}
              aria-label="Back to Vault Corridor"
            >
              ← Vault
            </button>

            {/* 4 Diegetic hitboxes directly on the physical glowing steel divider tabs (MY SETS, DM, GX, 5D'S) */}
            {DRAWER_MAIN_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className="vault-drawer-divider-hitbox"
                style={{ left: t.left, top: t.top, width: t.width, height: t.height }}
                data-era-tab={t.id}
                aria-label={`${t.label} (${eraCounts.get(t.id) ?? 0} sets)`}
                onClick={() => handleEraSelect(t.id, t.label)}
              />
            ))}

            {/* Sleek engraved-brass secondary Era strip tucked along the bottom steel lip */}
            <div className="vault-drawer-brass-lip" role="group" aria-label="More Eras">
              {DRAWER_EXTRA_ERAS.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  className="vault-lip-tab"
                  data-era-tab={e.id}
                  onClick={() => handleEraSelect(e.id, e.label)}
                >
                  <span>{e.short}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Fast GPU-accelerated Drawer Unlock / 3D Collector Folder-Open Transition */}
      {transition && (
        <div
          className={`vault-transition-overlay is-${transition.kind}`}
          aria-live="polite"
        >
          {transition.kind === 'folder-open' ? (
            <div className="vault-folder-anim">
              <div className="vault-folder-back" />
              <div className="vault-folder-pages" />
              <div className="vault-folder-cover">
                <span className="vault-folder-crest">CARDVAULT</span>
                <strong className="vault-folder-label">{transition.label}</strong>
                <span className="vault-folder-sub">{transition.subtitle}</span>
              </div>
            </div>
          ) : (
            <div className="vault-slide-anim">
              <div className="vault-slide-plate">
                <span className="vault-slide-kicker">UNLOCKING VAULT</span>
                <strong className="vault-slide-label">{transition.label}</strong>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
