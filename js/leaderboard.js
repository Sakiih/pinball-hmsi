const LEADERBOARD_STORAGE_KEY = 'hmsi_pinball_leaderboard_v1';

export const MAX_ENTRIES = 10;
export const MAX_NAME_LENGTH = 15;

const DEFAULT_SEED = [
  { id: 'seed-1', name: 'HMSI-BOT', score: 4250, date: '2026-11-20T10:00:00.000Z' },
  { id: 'seed-2', name: 'UNTAN-SI', score: 3100, date: '2026-11-22T14:30:00.000Z' },
  { id: 'seed-3', name: 'LAB-KAMPUS', score: 2400, date: '2026-11-24T09:15:00.000Z' },
  { id: 'seed-4', name: 'ARCADE-PTK', score: 1750, date: '2026-11-26T16:45:00.000Z' },
  { id: 'seed-5', name: 'ORBIT-99', score: 1100, date: '2026-11-28T19:20:00.000Z' }
];

const ID_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function checkStorageAvailable() {
  try {
    const probe = '__hmsi_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

function sanitizeEntries(list) {
  if (!Array.isArray(list)) {
    return [];
  }
  return list
    .filter((item) => item && typeof item.name === 'string' && Number.isFinite(Number(item.score)))
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `entry-${idx}-${Date.now()}`,
      name: item.name.trim().slice(0, MAX_NAME_LENGTH) || 'PEMAIN',
      score: Math.max(0, Math.floor(Number(item.score))),
      date: typeof item.date === 'string' ? item.date : new Date().toISOString()
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_ENTRIES);
}

function writeEntries(entries) {
  if (!checkStorageAvailable()) {
    return false;
  }
  try {
    window.localStorage.setItem(LEADERBOARD_STORAGE_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

export function loadLeaderboard() {
  const storageAvailable = checkStorageAvailable();
  if (!storageAvailable) {
    return {
      entries: sanitizeEntries(DEFAULT_SEED),
      isDefaultSeed: true,
      storageAvailable: false
    };
  }

  const raw = window.localStorage.getItem(LEADERBOARD_STORAGE_KEY);
  if (raw === null) {
    const seeded = sanitizeEntries(DEFAULT_SEED);
    writeEntries(seeded);
    return {
      entries: seeded,
      isDefaultSeed: true,
      storageAvailable: true
    };
  }

  try {
    const parsed = JSON.parse(raw);
    return {
      entries: sanitizeEntries(parsed),
      isDefaultSeed: false,
      storageAvailable: true
    };
  } catch {
    return {
      entries: [],
      isDefaultSeed: false,
      storageAvailable: true
    };
  }
}

export function saveScore(rawName, score) {
  const cleanName = String(rawName ?? '').trim().slice(0, MAX_NAME_LENGTH);
  if (!cleanName) {
    return {
      ok: false,
      error: 'Nama pemain wajib diisi.',
      entries: loadLeaderboard().entries,
      savedId: null,
      rank: -1,
      isTopTen: false,
      storageAvailable: checkStorageAvailable()
    };
  }

  const { entries, storageAvailable } = loadLeaderboard();
  const safeScore = Math.max(0, Math.floor(Number(score) || 0));
  const newEntry = {
    id: `score-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    score: safeScore,
    date: new Date().toISOString()
  };

  const merged = sanitizeEntries([...entries, newEntry]);
  const savedIndex = merged.findIndex((item) => item.id === newEntry.id);
  const isTopTen = savedIndex !== -1;
  const persisted = writeEntries(merged);

  return {
    ok: true,
    error: null,
    entries: merged,
    savedId: isTopTen ? newEntry.id : null,
    rank: isTopTen ? savedIndex + 1 : -1,
    isTopTen,
    storageAvailable: storageAvailable && persisted
  };
}

export function resetLeaderboard() {
  const persisted = writeEntries([]);
  return {
    entries: [],
    storageAvailable: checkStorageAvailable() && persisted
  };
}

export function restoreDefaultLeaderboard() {
  const seeded = sanitizeEntries(DEFAULT_SEED);
  const persisted = writeEntries(seeded);
  return {
    entries: seeded,
    storageAvailable: checkStorageAvailable() && persisted
  };
}

export function getHighScore() {
  const { entries } = loadLeaderboard();
  return entries.length > 0 ? entries[0].score : 0;
}

export function formatDateId(isoDate) {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return '-';
  }
  const day = String(parsed.getDate()).padStart(2, '0');
  const month = ID_MONTHS[parsed.getMonth()] || 'Jan';
  const year = parsed.getFullYear();
  return `${day} ${month} ${year}`;
}
