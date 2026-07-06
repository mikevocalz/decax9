import { Asset } from 'expo-asset';

/**
 * D.E.C.A.'s ONLY source of facts: the Power Rangers archive in assets/docs.
 *
 * episodes.csv is ~257 KB — far past any sane Realtime-instructions budget —
 * so the split is: the compact seasons overview inlines into the system
 * prompt, and episode-level facts flow through the `search_archive` function
 * tool, answered from the parsed CSV in memory.
 */
const SEASONS_CSV = require('../assets/docs/seasons.csv');
const EPISODES_CSV = require('../assets/docs/episodes.csv');

export interface OrbArchive {
  /** Compact per-season overview — inline into the session instructions. */
  seasonsSummary: string;
  /** Keyword search over episodes — the search_archive tool body. */
  search: (query: string) => string;
}

/** Offline lane: compose a short SPOKEN answer from the archive — the only
 *  fact source, so the fallback is Power-Rangers-only by construction. */
export function answerFromArchive(query: string, archive: OrbArchive | null): string {
  if (!archive) return "My archive hasn't finished loading yet — one moment.";
  const results = archive.search(query);
  if (results.startsWith('No archive entries') || results === 'Empty query.') {
    return "That's outside my archive. Ask me about Power Rangers seasons or episodes.";
  }
  const first = results.split('\n')[0]!;
  return first.length > 320 ? `${first.slice(0, 320)}…` : first;
}

// Minimal RFC-4180 parser — episode descriptions are quoted and hold commas.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.length > 0)) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.length > 0)) rows.push(row);
  return rows;
}

async function fetchAsset(mod: number): Promise<string> {
  const asset = Asset.fromModule(mod);
  await asset.downloadAsync();
  const res = await fetch(asset.localUri ?? asset.uri);
  return res.text();
}

interface Episode {
  id: string;
  season: string;
  num: string;
  title: string;
  air: string;
  rating: string;
  votes: string;
  desc: string;
  haystack: string;
}

export async function loadArchive(log: (m: string) => void = () => {}): Promise<OrbArchive> {
  const [seasonsText, episodesText] = await Promise.all([
    fetchAsset(SEASONS_CSV),
    fetchAsset(EPISODES_CSV),
  ]);

  // seasons.csv: title,num,episodes,abbr,first,last,producer,rating,logo,poster
  const seasonRows = parseCsv(seasonsText).slice(1);
  const seasonsSummary = seasonRows
    .map(
      (r) =>
        `${r[0]} (${r[3]}): season ${r[1]}, ${r[2]} episodes, aired ${r[4]} to ${r[5]}, producer ${r[6]}, IMDB ${r[7]}`
    )
    .join('\n');

  // episodes.csv: id,season_title,num,title,air_date,rating,votes,description
  const episodes: Episode[] = parseCsv(episodesText)
    .slice(1)
    .map((r) => ({
      id: r[0] ?? '',
      season: r[1] ?? '',
      num: r[2] ?? '',
      title: r[3] ?? '',
      air: r[4] ?? '',
      rating: r[5] ?? '',
      votes: r[6] ?? '',
      desc: r[7] ?? '',
      haystack: `${r[0]} ${r[1]} ${r[3]} ${r[7]}`.toLowerCase(),
    }));

  log(`[Orb-knowledge] archive: ${seasonRows.length} seasons, ${episodes.length} episodes`);

  const search = (query: string): string => {
    const q = query.toLowerCase().trim();
    if (!q) return 'Empty query.';
    const terms = q.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
    const scored = episodes
      .map((e) => {
        let score = 0;
        for (const t of terms) {
          if (e.id.toLowerCase() === t) score += 6;
          if (e.title.toLowerCase().includes(t)) score += 3;
          if (e.season.toLowerCase().includes(t)) score += 1.5;
          if (e.haystack.includes(t)) score += 1;
        }
        // Whole-phrase bonus — "green with evil" should beat scattered hits.
        if (e.haystack.includes(q)) score += 8;
        return { e, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);

    const seasonHits = seasonRows
      .filter((r) => terms.some((t) => `${r[0]} ${r[3]}`.toLowerCase().includes(t)))
      .slice(0, 3)
      .map(
        (r) =>
          `SEASON ${r[0]} (${r[3]}): ${r[2]} episodes, aired ${r[4]} to ${r[5]}, producer ${r[6]}, IMDB ${r[7]}`
      );

    if (scored.length === 0 && seasonHits.length === 0) {
      return 'No archive entries matched that query.';
    }
    const lines = scored.map(({ e }) => {
      const d = e.desc.length > 220 ? `${e.desc.slice(0, 220)}…` : e.desc;
      return `${e.id} "${e.title}" — ${e.season} ep ${e.num}, aired ${e.air}, IMDB ${e.rating} (${e.votes} votes). ${d}`;
    });
    return [...seasonHits, ...lines].join('\n');
  };

  return { seasonsSummary, search };
}
