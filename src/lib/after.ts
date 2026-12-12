import { pilots, readings, type Reading } from '../data/readings';
import type { Episode, Title } from './db';
import { code, completeSchedule, dayKey } from './schedule';

// These are exercises. They assume no particular scene or intention on the part of a filmmaker.
export const exercises: Reading[] = [
  {
    subject: 'Editing', headline: 'Who gets the reaction shot?',
    observation: 'Recall a moment when someone delivers bad news. Stay with the speaker in your imagination, then replay the words over the listener’s face. Notice which version makes you want to forgive the speaker.',
    counter: 'A reaction can give you access to a private feeling. It can also tell you what to feel before you have had time to decide.',
    question: 'Whose face were you watching when you made up your mind?',
  },
  {
    subject: 'Sound', headline: 'Take away the music',
    observation: 'Find a moment that moved you. Try to hear just the room, the breathing, the spaces between words. Imagine the music entering ten seconds later.',
    counter: 'Music can lend a character feelings the performance has yet to earn. It can also let you hear an emotion the character is working very hard to conceal.',
    question: 'Which feeling belongs to the person on screen, and which belongs to you?',
  },
  {
    subject: 'Space', headline: 'Who has to cross the room?',
    observation: 'Picture two people who want different things. Trace their movements. Who gets to sit still, who waits by the door and who has to move closer to be heard?',
    counter: 'Stillness can look like power until you imagine what would happen if the seated person tried to leave.',
    question: 'Could you tell who had the upper hand with the sound off?',
  },
  {
    subject: 'Judgement', headline: 'Give the inconvenient person five minutes',
    observation: 'Choose someone who got in the way of what you wanted to happen. Start the story five minutes before they walk into the scene. Give them a perfectly ordinary obligation of their own.',
    counter: 'Access to someone’s private life can look like evidence of good character. It may simply be a privilege the storyteller has given them.',
    question: 'Who got your sympathy largely because you arrived with them?',
  },
  {
    subject: 'Time', headline: 'What happened in the missing time?',
    observation: 'Recall a decision and the next time you saw its consequences. Think of the work that must have happened between those images. Imagine sitting through just two minutes of it.',
    counter: 'Skipping the labour might keep a story moving. It can also make a difficult choice look effortless for the person who made it.',
    question: 'Whose time was treated as disposable?',
  },
  {
    subject: 'Performance', headline: 'Watch the hands',
    observation: 'Bring back a line that sounded sincere. What was the speaker doing with their hands, eyes or posture? Try the line again with the gesture reversed.',
    counter: 'A contradiction between words and movement could expose a lie. It might also show how much effort telling the truth takes.',
    question: 'Which did you believe first, the words or the body?',
  },
  {
    subject: 'Point of view', headline: 'Who is allowed to be alone?',
    observation: 'Pick someone you remember vividly. Can you picture them alone, doing something for no one else? Try the same with the person closest to them.',
    counter: 'Private moments can make a character seem more real. Withholding them can also protect a person from being reduced to an explanation.',
    question: 'Who became more interesting because you could never quite see inside?',
  },
  {
    subject: 'Framing', headline: 'Move the camera one step back',
    observation: 'Think of a close-up that stayed with you. Widen it until you can see the furniture, the other people and the exits. Notice which detail changes the emotion.',
    counter: 'A close-up makes a feeling urgent. It may also turn a problem shared by everyone in the room into one person’s private distress.',
    question: 'What would have to be outside the frame for your first reading to be wrong?',
  },
];

export type Entry = { title: Title; reading?: Reading; complete: boolean };

export function entries(titles: Title[], episodes: Episode[], seen: Set<number>): Entry[] {
  const byTitle = new Map<string, Episode[]>();
  for (const e of episodes) {
    const eps = byTitle.get(e.titleId) ?? [];
    eps.push(e);
    byTitle.set(e.titleId, eps);
  }
  return titles.flatMap<Entry>((title) => {
    if (title.status === 'want' || title.status === 'dropped') return [];
    const id = title.imdb ?? '';
    if (title.kind === 'film') return title.status === 'watched'
      ? [{ title, reading: readings[id], complete: true }] : [];
    const eps = byTitle.get(title.id) ?? [];
    if (!eps.some((e) => seen.has(e.id) && !e.missingSince)) return [];
    const first = eps.filter((e) => !e.missingSince && e.season === 1 && e.number === 1);
    const pilot = first.length === 1 && seen.has(first[0].id) ? pilots[id] : undefined;
    // A truncated list of seasons can agree perfectly with a truncated set of orders.
    const complete = !!pilot?.finale && eps.some((e) => code(e) === pilot.finale) &&
      title.status === 'watched' && completeSchedule(title, eps) &&
      eps.every((e) => !e.missingSince && seen.has(e.id));
    return [{ title, reading: pilot, complete }];
  });
}

// Rotate on local calendar days, including the two changes of clock. Every entry is reachable once per lap.
export const dayNumber = (now: Date) => Date.parse(dayKey(now)) / 864e5;
export function programme(items: Entry[], day: number) {
  const rotate = (rows: Entry[], turn: number) => {
    const start = turn % rows.length || 0;
    return [...rows.slice(start), ...rows.slice(0, start)];
  };
  const essays = items.filter((x) => x.reading);
  const others = items.filter((x) => !x.reading);
  if (!essays.length || !others.length) return rotate(items, day);
  const interval = essays.length === 1 ? 2 : 3;
  const turn = Math.floor(day / interval);
  const primary = rotate(essays, day - turn);
  const secondary = rotate(others, turn);
  const [first, second] = day % interval === interval - 1 ? [secondary, primary] : [primary, secondary];
  // Feature a close reading when possible. Mix in titles without a dedicated essay.
  const result: Entry[] = [];
  for (let i = 0; i < Math.max(essays.length, others.length); i++) {
    if (first[i]) result.push(first[i]);
    if (second[i]) result.push(second[i]);
  }
  return result;
}

export function angle(entry: Entry, day: number, step: number) {
  if (entry.reading && step === 0) return entry.reading;
  const offset = [...entry.title.id].reduce((n, c) => n * 31 + c.charCodeAt(0) >>> 0, 0);
  return exercises[(day + offset + step - Number(!!entry.reading)) % exercises.length];
}

const bridges: Record<string, string> = {
  Memory: 'Who can challenge a memory once it feels like evidence?',
  Power: 'Who has to work hardest to earn a moment of approval?',
  Time: 'Whose waiting do you actually have to sit through?',
  Looking: 'When does the pleasure of watching start to feel like complicity?',
  Intimacy: 'What can be said through an intermediary that cannot be said face to face?',
  Class: 'Whose comfort depends on somebody else being available?',
  Judgement: 'Whose uncertainty are you willing to forgive?',
  Freedom: 'Who sets the terms on which a choice counts as free?',
  Responsibility: 'Who has to live with the consequences of someone else’s decision?',
  Belief: 'What did you want to believe despite the evidence?',
};

// Both readings must be available. Each question stays within the same spoiler boundary as its pair.
const pairs = [
  ['tt2543164', 'tt19770238', 'Family time', 'A mother sees a daughter’s future. A daughter tries to see a father’s past. Which cut first made you doubt whose memory you were watching?'],
  ['tt2543164', 'tt15239678', 'Knowing the future', 'Louise and Paul both see a future that will hurt someone they love. How does putting Ian or Chani at the edge of that knowledge affect your judgement?'],
  ['tt15239678', 'tt2582802', 'An audience of one', 'Put Chani’s face beside Fletcher’s at the end of the performance. Whose approval did you need before you could enjoy the spectacle?'],
  ['tt6751668', 'tt7660850', 'A job or a game?', 'The job interview in the Park house and Roman’s baseball wager both look like tests of ability. Who gets to decide when the test is over?'],
  ['tt0118694', 'tt13238346', 'The third person', 'Imagine the rehearsals in Hong Kong and the conversation in the New York bar from the position of a spouse. What changes when the spouse is in the frame?'],
  ['tt0133093', 'tt11280740', 'The right to know', 'Neo gets a choice before he wakes up. Helly gets a questionnaire. How much could either have understood about the terms of consent?'],
  ['tt0405094', 'tt17009710', 'Listening in', 'Put the man in headphones beside the people in court. Who takes more liberties in imagining the lives behind the voices?'],
  ['tt8613070', 'tt27503384', 'Looking again', 'A painter studies a face. A cleaner photographs a tree. Which details only become visible because someone returns to the same spot?'],
  ['tt0050083', 'tt1832382', 'The empty chair', 'In one film the jury has a room of its own. In the other a couple face the lens and plead their case. Which made you feel more responsible for reaching a verdict?'],
  ['tt15398776', 'tt7366338', 'A delayed sound', 'The flash at Trinity and the distant glow seen from Pripyat both leave a pause before the danger feels real. What does each scene let you enjoy in that pause?'],
];

export function connection(current: Entry, all: Entry[]) {
  const others = all.filter((x) => x.title.id !== current.title.id);
  if (current.reading) for (const [a, b, label, question] of pairs) {
    const id = current.title.imdb;
    if (id !== a && id !== b) continue;
    const other = others.find((x) => x.reading && x.title.imdb === (id === a ? b : a));
    if (other) return { other, label, question };
  }
  const subject = current.reading?.subject;
  const related = subject && others.find((x) => x.reading?.subject === subject);
  if (related && subject) return { other: related, label: subject, question: bridges[subject] };
  for (const theme of current.title.themes ?? []) {
    const other = others.find((x) => x.title.themes?.includes(theme));
    if (other) return { other, label: 'Your theme · ' + theme, question: 'What did the same idea make you feel differently the second time?' };
  }
  for (const p of current.title.people.filter((p) => p.qid && (p.role === 'director' || p.role === 'creator'))) {
    const other = others.find((x) => x.title.people.some((q) => q.qid === p.qid && q.role === p.role));
    if (other) return { other, label: p.name, question: 'Which small choice would have given away who made both?' };
  }
}
