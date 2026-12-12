import type { Episode, Title } from './db';
import { code, type Progress } from './schedule';
import { EXPECTATIONS, scoreText, makerAffinity, rated, mean, beforeWatching } from './taste';

/**
 * Something to talk about after an evening's watching, not homework: one at a time, with another on request.
 * `mid` ones are for a series you are partway through, `end` ones wait until you have seen it all; none says
 * anything about the story, so none can spoil it.
 */
export const QUESTIONS: { q: string; when?: 'mid' | 'end' }[] = [
  { q: 'Which moment would you happily watch again right now?' },
  { q: 'Whose side are you on, and has that changed?' },
  { q: 'Which character would you want at dinner, and which would you quietly avoid?' },
  { q: 'Who does someone in it remind you of?' },
  { q: 'What would you have done in their place?' },
  { q: 'What does it get right about people that most stories miss?' },
  { q: 'If you could ask the writers one thing, what would it be?' },
  { q: 'What did the music, the light or the pace say that the words did not?' },
  { q: 'Underneath the plot, what is it really about?' },
  { q: 'What do you think happens next, and what are you hoping does not?', when: 'mid' },
  { q: 'Who are you trusting least right now?', when: 'mid' },
  { q: 'Which thread are you most impatient to see pay off?', when: 'mid' },
  { q: 'Did the ending feel earned, or did it just stop?', when: 'end' },
  { q: 'What will you still remember about it in a year?', when: 'end' },
  { q: 'Who exactly would you tell to watch it, and who never?', when: 'end' },
  { q: 'If it is about one idea, what is it, in a sentence?', when: 'end' },
];

/** The `turn`th question for a title: the same each visit, every one of its list before any comes round again. */
export function questionFor(id: string, finished = true, turn = 0): string {
  let h = 0;
  for (const c of id) h = (h * 33 + c.charCodeAt(0)) >>> 0;
  const list = QUESTIONS.filter((x) => x.when !== (finished ? 'mid' : 'end'));
  return list[(h + turn) % list.length].q;
}

/** How far into a series you are, for anything that could spoil it. Nothing for a film, or a series seen to its end. */
export type Place = Pick<Progress, 'lastSeen' | 'next' | 'skipped' | 'unlisted'> & { scheduleVerified?: boolean };
/** Seen to the very end: proven by the schedule, or a finish you confirmed of a series that is over. */
export const finishedAll = (t: Title, p: Place) =>
  t.kind === 'film' ? t.status === 'watched' : ((p.scheduleVerified === true || (t.status === 'watched' && t.showStatus === 'Ended')) && !!p.lastSeen && !p.next && !p.skipped && !p.unlisted);

function spoilerRule(t: Title, p: Place | undefined, ok: string): string {
  if (t.kind === 'film') return t.status === 'watched' ? ok : 'I have not finished the film. Ask where I stopped before discussing any scenes. No spoilers.';
  if (p && finishedAll(t, p)) return ok;
  if (!p?.lastSeen) return 'Strict rule: I have not recorded which episodes I have seen. Ask me how far I am before saying anything about the story.';
  const skipped = p.skipped ? ` I also skipped ${p.skipped} earlier episode${p.skipped > 1 ? 's' : ''}: check with me before relying on one.` : '';
  return `Strict rule: I have seen it only up to and including ${code(p.lastSeen)}. Say nothing about anything that happens after that: no hints, foreshadowing or "this becomes important later".${skipped}`;
}

const makers = (t: Title) => t.people.filter((p) => p.role === 'director' || p.role === 'creator').map((p) => p.name).slice(0, 2).join(' and ');
const what = (t: Title) => `${t.name}${t.year ? ` (${t.year})` : ''}${makers(t) ? `, ${t.kind === 'film' ? 'directed' : 'created'} by ${makers(t)}` : ''}`;

/** Theme words from a pasted line like "Themes: memory; grief" (the review prompt asks for one); from a whole pasted review, only that line. */
export const parseThemes = (s: string) => [
  ...new Set(
    (s.match(/^\s*themes?\s*:.*$/im)?.[0] ?? s)
      .replace(/^\s*themes?\s*:/i, '')
      .split(/[;,\n]/)
      .map((x) => x.trim().toLowerCase().replace(/\.$/, ''))
      .filter((x) => x && x.length <= 40),
  ),
];

/**
 * What you have said about it, as plain statements an assistant can work from. Nothing invented, and
 * nobody else's name: your partner is "my partner".
 */
function yourView(t: Title, library: Title[]): string[] {
  const lines: string[] = [];
  if (t.rating) lines.push(`My rating: ${t.rating}/10${t.partnerRating ? ` (my partner: ${t.partnerRating}/10)` : ''}.`);
  if (t.expectation && beforeWatching(t)) {
    const exp = (t.expectation - 1) * 25;
    const got = t.rating ? (t.rating - 1) * (100 / 9) : undefined;
    const verdict = got === undefined ? '' : got - exp >= 25 ? ' It turned out better than I expected.' : exp - got >= 25 ? ' It fell short of that.' : ' It was about what I expected.';
    lines.push(`After the trailer I was "${EXPECTATIONS[t.expectation].toLowerCase()}".${verdict}`);
  }
  if (t.themes?.length) lines.push(`What it was about for me: ${t.themes.join(', ')}.`);
  if (t.note?.trim()) lines.push(`My notes:\n"""\n${t.note.trim()}\n"""`);
  const others = rated(library.filter((x) => x.id !== t.id));
  if (others.length >= 5 && t.rating) lines.push(`For calibration: I rate things ${mean(others.map((x) => x.rating!)).toFixed(1)}/10 on average.`);
  const makers = makerAffinity(others, 2);
  for (const p of t.people.filter((p) => p.role === 'director' || p.role === 'creator')) {
    const a = makers.find((m) => (m.qid && p.qid ? m.qid === p.qid : m.key === p.name));
    if (a) lines.push(`I have rated ${a.n} other titles by ${p.name}, ${a.avg.toFixed(1)}/10 on average (${a.of.slice(0, 3).map((x) => x.name).join(', ')}).`);
  }
  const critics = t.critics.filter((c) => ['Rotten Tomatoes', 'Rotten Tomatoes average', 'Metacritic'].includes(c.source));
  if (critics.length) lines.push(`Critics, for reference only: ${critics.map(scoreText).join('; ')}.`);
  return lines;
}

export interface ReviewOptions {
  length: 'short' | 'full';
  spoilers: boolean;
}

/**
 * A prompt that turns a rating, a few theme words and rough notes into a review in your own voice.
 * It forbids invented opinions and asks for inferences to be marked, so the draft stays yours.
 */
export function reviewPrompt(t: Title, library: Title[], o: ReviewOptions, place?: Place): string {
  const view = yourView(t, library);
  return [
    `Write a review of ${what(t)} in my voice, as if I wrote it myself.`,
    view.length ? view.join('\n') : 'I have not noted anything yet: ask me three short questions about my reaction before writing anything.',
    [
      'Rules:',
      '- Use only the reactions above. Do not invent opinions, praise or criticism I did not give.',
      '- Where you have to infer something to make it read well, put that part in [square brackets] so I can check it.',
      `- ${o.spoilers ? spoilerRule(t, place, 'Spoilers are fine.') : `No spoilers beyond the basic setup.${t.kind === 'show' ? ` ${spoilerRule(t, place, '')}` : ''}`.trim()}`,
      `- ${o.length === 'short' ? 'Three to five sentences, first person, conversational, like a Letterboxd review. No headings.' : '300–450 words, first person, with a one-line verdict at the end. No headings.'}`,
      '- Plain, specific language; no clichés like "a must-watch" or "a rollercoaster".',
    ].join('\n'),
    'After the review, add one last line suggesting up to three themes it was really about for me, exactly in the form: Themes: one; two; three',
  ].join('\n\n');
}

export function reflectPrompt(t: Title, library: Title[] = [], place?: Place): string {
  return [
    (t.kind === 'film' ? t.status === 'watched' : place && finishedAll(t, place)) ? `I just watched ${what(t)}.` : `I am watching ${what(t)}.`,
    ...yourView(t, library),
    `Help me think about it more deeply: offer two or three distinct interpretations (including one I probably have not considered), the philosophical questions it raises, and where it sits among related works. ${spoilerRule(t, place, 'Spoilers are fine.')} Challenge my reading where it seems thin. Keep it conversational and end with one question back to me.`,
  ].filter(Boolean).join('\n\n');
}

export function recapPrompt(t: Title, last: Episode, skipped = 0): string {
  return [
    `Give me a spoiler-safe recap of the series ${what(t)}, up to and including ${code(last)}${last.name ? ` "${last.name}"` : ''}.`,
    `Strict rule: say nothing about anything that happens after that episode — no hints, foreshadowing or "this becomes important later".${skipped ? ` I skipped ${skipped} earlier episode${skipped > 1 ? 's' : ''}; ask which before covering it.` : ''}`,
    `Cover where each main character stands, the open questions, and the key relationships, in under 300 words.`,
  ].join('\n\n');
}

/**
 * A new, empty chat. The prompt goes by the clipboard, not in the address: an address with your notes in
 * it is kept in browser history and server logs, long ones break, and some assistants send a prefilled
 * prompt before you have read it.
 */
export const ASSISTANTS = { claude: 'https://claude.ai/new', chatgpt: 'https://chatgpt.com/' } as const;
