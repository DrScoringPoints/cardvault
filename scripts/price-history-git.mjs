#!/usr/bin/env node
/**
 * Durable price history in git, on branch price-history.
 * GitHub Pages can serve a cached older file for 10 minutes, so the next publish
 * reads this branch instead of trusting the live site alone.
 * The branch holds only tcgcsv-prices.json. No collection data.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { decodeHistory, encodeHistory } from './price-history-codec.mjs';
import { validateSnapshot, valueAt } from './price-history.mjs';
import { compactGroupSnapshot } from './price-history-groups.mjs';

export const HISTORY_BRANCH = process.env.CARDVAULT_HISTORY_BRANCH || 'price-history';
const FILE = 'tcgcsv-prices.json';

function git(args, opts = {}) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, ...opts }).trim();
}

function remoteName() {
  return process.env.CARDVAULT_HISTORY_REMOTE || 'origin';
}

/** null when the branch does not exist. Throws when git cannot be read. */
export function readGitHistory() {
  if (process.env.CARDVAULT_HISTORY_GIT === 'off') return null;
  const remote = remoteName();
  let listed = '';
  try {
    listed = git(['ls-remote', '--heads', remote, HISTORY_BRANCH]);
  } catch (err) {
    throw new Error('could not check the git price history (' + (err.stderr || err.message).toString().trim() + ')');
  }
  if (!listed) return null;
  try {
    git(['fetch', '--quiet', remote, HISTORY_BRANCH]);
    const text = git(['show', 'FETCH_HEAD:' + FILE]);
    const snap = JSON.parse(text);
    validateSnapshot(snap, { requireHistory: true });
    return { snap, text };
  } catch (err) {
    throw new Error('could not read the git price history (' + (err.stderr || err.message).toString().trim() + ')');
  }
}

/** Saved daily snapshots on the price-history branch, oldest first, for the one-time per-group backfill. */
export function readPastGroupSnapshots(days) {
  if (process.env.CARDVAULT_HISTORY_GIT === 'off') return [];
  const remote = remoteName();
  if (!git(['ls-remote', '--heads', remote, HISTORY_BRANCH])) return [];
  try {
    const shallow = git(['rev-parse', '--is-shallow-repository']) === 'true';
    git(['fetch', '--quiet', ...(shallow ? ['--unshallow'] : []), remote, HISTORY_BRANCH]);
  } catch (err) {
    throw new Error('could not read saved daily snapshots (' + (err.stderr || err.message).toString().trim() + ')');
  }
  const head = git(['rev-parse', 'FETCH_HEAD']);
  const commits = git(['rev-list', head]).split(/\s+/).filter(Boolean);
  const byDay = new Map();
  for (const c of commits) {
    const snap = JSON.parse(git(['show', c + ':' + FILE]));
    const compact = compactGroupSnapshot(snap);
    if (compact.day && days.includes(compact.day) && !byDay.has(compact.day)) byDay.set(compact.day, compact);
    if (days.every((d) => byDay.has(d))) break;
    if (compact.day && days.length && compact.day < days[0]) break;
  }
  return days.filter((d) => byDay.has(d)).map((d) => byDay.get(d));
}

function seriesValue(flat, days, day) {
  const i = days.indexOf(day);
  if (i < 0) return undefined;
  return valueAt(flat, i);
}

/** Union of history days. A day only one copy has is kept. On a shared day, the newer file wins if values differ. */
export function mergeHistories(a, b, preferB = false) {
  if (!a) return b ? decodeHistory(b) : null;
  if (!b) return decodeHistory(a);
  const left = decodeHistory(a);
  const right = decodeHistory(b);
  const days = [...new Set([...left.days, ...right.days])].sort();
  const keys = new Set([...Object.keys(left.series), ...Object.keys(right.series)]);
  const series = {};
  for (const k of keys) {
    const out = [];
    let last;
    let started = false;
    for (let i = 0; i < days.length; i++) {
      const day = days[i];
      const lv = left.days.includes(day) ? seriesValue(left.series[k], left.days, day) : undefined;
      const rv = right.days.includes(day) ? seriesValue(right.series[k], right.days, day) : undefined;
      let v;
      if (lv === undefined && rv === undefined) continue;
      if (lv === undefined) v = rv;
      else if (rv === undefined) v = lv;
      else if (lv === rv) v = lv;
      else v = preferB ? rv : lv;
      if (!started) {
        if (v == null && lv == null && rv == null) continue;
        started = true;
      }
      if (v === last) continue;
      out.push(i, v ?? null);
      last = v;
    }
    if (out.length) series[k] = out;
  }
  return { v: 1, days, series };
}

export function mergeSnapshots(gitSnap, liveSnap) {
  if (!gitSnap) return liveSnap;
  if (!liveSnap) return gitSnap;
  const gitNewer = Date.parse(gitSnap.fetchedAt) >= Date.parse(liveSnap.fetchedAt);
  const base = gitNewer ? gitSnap : liveSnap;
  const history = mergeHistories(gitSnap.history, liveSnap.history, !gitNewer);
  return { ...base, history: history ? encodeHistory(history) : base.history };
}

function remoteBranchSha(remote) {
  const listed = git(['ls-remote', '--heads', remote, HISTORY_BRANCH]);
  if (!listed) return null;
  return listed.split(/\s+/)[0];
}

function commitSnapshot(text, parentSha, indexFile) {
  const env = { ...process.env, GIT_INDEX_FILE: indexFile };
  if (parentSha) git(['read-tree', parentSha], { env });
  else git(['read-tree', '--empty'], { env });
  const blob = git(['hash-object', '-w', '--stdin'], { input: text, env });
  git(['update-index', '--add', '--cacheinfo', '100644,' + blob + ',' + FILE], { env });
  const tree = git(['write-tree'], { env });
  const args = ['-c', 'user.name=CardVault prices', '-c', 'user.email=prices@local', 'commit-tree', tree, '-m', 'Save daily price history'];
  if (parentSha) args.push('-p', parentSha);
  return git(args, { env });
}

function mergedText(oursText, theirsText) {
  const ours = JSON.parse(oursText);
  const theirs = JSON.parse(theirsText);
  validateSnapshot(ours, { requireHistory: true });
  validateSnapshot(theirs, { requireHistory: true });
  const merged = mergeSnapshots(theirs, ours);
  return JSON.stringify(merged);
}

export function saveGitHistory(file) {
  let text = readFileSync(file, 'utf8');
  const snap = JSON.parse(text);
  validateSnapshot(snap, { requireHistory: true });
  const remote = remoteName();
  const dir = mkdtempSync(join(tmpdir(), 'cv-price-history-'));
  const indexFile = join(dir, 'index');
  const beforeBranch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const beforeStatus = git(['status', '--porcelain']);
  for (let attempt = 0; attempt < 4; attempt++) {
    let parent = null;
    try { parent = remoteBranchSha(remote); }
    catch (err) {
      throw new Error('could not check the git price history (' + (err.stderr || err.message).toString().trim() + ')');
    }
    if (parent) {
      git(['fetch', '--quiet', remote, HISTORY_BRANCH]);
      parent = git(['rev-parse', 'FETCH_HEAD']);
      const theirs = git(['show', parent + ':' + FILE]);
      if (theirs === text) {
        console.log('git price history already matches');
        return;
      }
      if (attempt > 0 || theirs !== text) {
        // Keep days that landed on the branch after this run started.
        text = mergedText(text, theirs);
        if (theirs === text) {
          console.log('git price history already matches');
          return;
        }
      }
    }
    const commit = commitSnapshot(text, parent, indexFile);
    try {
      git(['push', '--quiet', remote, commit + ':refs/heads/' + HISTORY_BRANCH]);
      const afterBranch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
      const afterStatus = git(['status', '--porcelain']);
      if (afterBranch !== beforeBranch || afterStatus !== beforeStatus) {
        throw new Error('price history save changed the checkout');
      }
      if (text !== readFileSync(file, 'utf8')) writeFileSync(file, text);
      console.log('saved git price history on ' + HISTORY_BRANCH);
      return;
    } catch (err) {
      const msg = (err.stderr || err.message || '').toString();
      if (attempt === 3 || !/rejected|fetch first|non-fast-forward|failed to push/i.test(msg)) {
        throw new Error('could not save the git price history (' + msg.trim() + ')');
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, file] = process.argv.slice(2);
  try {
    if (cmd !== 'save' || !file) throw new Error('usage: node scripts/price-history-git.mjs save <file>');
    saveGitHistory(file);
  } catch (err) {
    console.error((process.env.GITHUB_ACTIONS ? '::error::' : '') + err.message);
    process.exit(1);
  }
}
