import { cleanUrl } from './links';

/** A site you can search when a saved link stops working. `{q}` is replaced by the title; without it, it is a home page. */
export interface Site {
  name: string;
  url: string;
}

const region = (navigator.language.split('-')[1] ?? 'gb').toLowerCase();

export const DEFAULT_SITES: Site[] = [
  { name: 'JustWatch', url: `https://www.justwatch.com/${region === 'gb' ? 'uk' : region}/search?q={q}` },
];

/** A bare domain typed in gets https://, as for a source. */
export const siteUrl = (s: Site, q: string) => (cleanUrl(s.url) ?? s.url).replace(/\{q\}/g, encodeURIComponent(q));

export const searches = (s: Site) => s.url.includes('{q}');

export function validSite(s: Site): boolean {
  return !!s.name.trim() && !!cleanUrl(s.url.replace(/\{q\}/g, 'x'));
}

/** What you typed in Settings: a results address where you searched for "parde" gets {q} in its place. */
export function newSite(name: string, url: string): Site {
  const u = url.trim();
  const q = u.includes('{q}') ? u : u.replace(/^((?:https?:\/\/)?[^/?#]+)(.*)$/i, (_, host: string, rest: string) => host + rest.replace(/parde/gi, '{q}'));
  return { name: name.trim(), url: cleanUrl(q) ?? q };
}
