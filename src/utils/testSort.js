export const TEST_SORT_OPTIONS = [
  { value: 'name_asc', label: 'Sort: Name (A → Z)' },
  { value: 'name_desc', label: 'Sort: Name (Z → A)' },
  { value: 'date_desc', label: 'Sort: Date (Newest first)' },
  { value: 'date_asc', label: 'Sort: Date (Oldest first)' }
];

function normalizeSearchText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function getTestTimestamp(test) {
  const raw = test?.createdAt || test?.updatedAt;
  if (raw) {
    const ms = Date.parse(raw);
    if (!Number.isNaN(ms)) return ms;
  }
  const m = String(test?.id || '').match(/(\d{12,})/);
  if (m) return Number(m[1]);
  return 0;
}

export function formatTestShortDate(test) {
  const ts = getTestTimestamp(test);
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return '';
  }
}

export function compareTestsByTitle(a, b) {
  return String(a?.title || '').localeCompare(String(b?.title || ''), undefined, {
    numeric: true,
    sensitivity: 'base'
  });
}

export function filterAndSortTests(tests = [], { searchQuery = '', sortBy = 'name_asc', groups = [] } = {}) {
  const groupNameById = new Map((groups || []).map((g) => [g.id, g.name || '']));
  const tokens = normalizeSearchText(searchQuery).trim().split(/\s+/).filter(Boolean);

  const filtered =
    tokens.length === 0
      ? [...tests]
      : tests.filter((t) => {
          const haystack = normalizeSearchText(
            `${t.title || ''} ${t.description || ''} ${t.skill || ''} ${groupNameById.get(t.groupId) || ''}`
          );
          return tokens.every((tok) => haystack.includes(tok));
        });

  filtered.sort((a, b) => {
    if (sortBy === 'name_desc') {
      return compareTestsByTitle(b, a) || getTestTimestamp(b) - getTestTimestamp(a);
    }
    if (sortBy === 'date_desc') {
      return getTestTimestamp(b) - getTestTimestamp(a) || compareTestsByTitle(a, b);
    }
    if (sortBy === 'date_asc') {
      return getTestTimestamp(a) - getTestTimestamp(b) || compareTestsByTitle(a, b);
    }
    // Default: 'name_asc' (A → Z, natural numeric order)
    return compareTestsByTitle(a, b) || getTestTimestamp(b) - getTestTimestamp(a);
  });

  return filtered;
}
