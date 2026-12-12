# Parde

Parde is a private film and TV companion for two people sharing one library. Keep your place, find something for tonight and revisit a scene together.

[Open Parde](https://ethan-ghoreishi.github.io/parde/). Your data belongs to the browser or installed app that recorded it. Save a backup from Settings before changing browser, device or installation. Check the new copy before removing the old one.

## What it does

- **Discover** opens with familiar films and series, so you can build your library by recognition: two taps rate a film, and a series can be marked all seen or placed at the last episode you saw. Other ways in follow what you loved, its makers and subjects, a decade, or somewhere you have nothing from; they change from visit to visit. **Next shelf** never repeats a title within a thread, and the next visit carries on from the shelf you had reached. Back and the tab bar find the shelf as you left it. **Second look** holds what you passed on. Undo on a shelf applies only to what was added there, while it is still that same record.
- **Add** — search titles *or people*. Every director, writer and actor opens their filmography (Wikidata), with what you already have marked.
- **Import** accepts Letterboxd, IMDb and typed lists. A unique IMDb id, or an exact title with the year given, goes straight in; anything else is offered, never guessed (an IMDb id nobody lists is looked for by title and asked about). A failed lookup stays visible for retry. Existing intentional edits take precedence. A new series and its progress save together; the date a finished series was seen is kept. Where progress is uncertain, you are asked.
- **Series progress** follows the furthest episode seen and calls out gaps. Bulk marks stop at released episodes. To finish automatically a show must have ended, every dated episode must be out and marked, and each season must match its order and numbering. Otherwise you can confirm the finish. A missing episode keeps its mark. A new ID inherits that mark only when its place, date and name agree. Returning shows can reopen without changing your calendar preference.
- **Tonight** separates in-progress viewing from unseen picks. Save a film’s minute on its title page and use the reminder with any player. Opening a source never marks it seen. When a link fails you can try the next or find a replacement. The picker uses your keenness and previous ratings. Check trailers and reveal published scores on demand.
- **Calendar** — two weeks from any day; a season drop is one card. *Released on Netflix* (the service's own date) is shown differently from *Airs on HBO (US)* (a broadcast, which says nothing certain about streaming). Neither confirms availability to you; the card says whether you have a source saved.
- **Sources** can be saved for a film, series, season or episode. If a reusable source fails on one episode, Parde can try another and still offer the first source on other episodes. Series patterns expand to the current episode. Links open without a referrer.
- **After the credits** rotates through watched titles. There are 41 original film readings and 10 opening episodes, matched by IMDb ID. Each offers a detail, an alternative interpretation and a question. Eight reusable viewing exercises are clearly labelled and available offline for any eligible title. Pairs can draw on a specific scene, a shared idea, your tags or a common filmmaker. A series needs a recorded episode for an exercise and the first episode for a pilot reading. Whole-series links also require a finished series, a verified schedule, every mark and the known finale.
- **Further reading** credits the author and publication separately from Parde’s own text. For eligible watched films you can also ask Parde to check the English Wikipedia article’s first 500 external links. It verifies the Wikidata ID and accepts only likely review paths on RogerEbert.com or The Guardian with a matching title and a year within one of release. Coverage is partial. Parde stores no third-party articles and contacts the publisher only when you open a link.
- **Your taste** starts with two finished titles at least three rating points apart with the same tagged theme or identified creator. Where evidence is sparse it offers a question about one film. Comparisons show the titles behind them. The score report keeps pre-choice observations separate from later ratings. It requires five ratings on each side and two standard errors of separation before describing a difference. These are clues from self-selected examples.
- **Themes and reviews** — after watching, tap a few words for what it was about (suggested from Wikidata subjects and your own past words). "Draft my review" builds a copy-ready prompt from your rating, themes and notes for Claude, ChatGPT or anything else; it forbids invented opinions, marks guesses in [brackets], never asks for spoilers past the episode you are up to, and ends with a `Themes:` line you can paste back. Opening an assistant copies the prompt and starts an empty chat to paste into: notes never go in a web address, and your partner is only "my partner". No AI runs inside Parde.

## Data and privacy

- Everything is stored in this browser's IndexedDB. No account, no server, no analytics.
- Lookups can send search terms, themes, title or creator names and catalogue IDs to Wikipedia, Wikidata and TVmaze. Images load from Wikimedia or TVmaze. Opening trailers, critic links or viewing sources contacts those sites. A backup contains private notes and links. Keep it somewhere safe.
- **Back up** from Settings. Parde reads the export back and flags any unreadable record. Merge keeps the newest edit of each thing, clearing included, and everything only one side has; what you removed here stays removed unless the file has a later change to it. Leaving something blank is not clearing it. Replace uses the file as a complete snapshot. Undo swaps rather than discards, and two replaces in a row (the wrong file, then another) still undo to your own collection.
- Data does not sync between devices; move it with a backup file.

## Development

```bash
npm install
npm run dev        # http://localhost:5391
npm run check      # svelte-check + tsc
npm test           # unit tests (vitest, fake-indexeddb, recorded API fixtures)
npm run test:e2e   # Playwright: Chromium + iPhone WebKit, all APIs stubbed
npm run build
node scripts/seed.mjs # rebuild Discover's starter list from Wikidata (rarely)
```

Pushing to `main` runs every check and deploys to GitHub Pages.

## Key decisions

- **Score coverage.** Wikidata coverage varies widely. Its critic percentage, average score and audience percentage are different measures. Audience scores are scarce. Parde considers two scores together only if recorded within a year of each other or both sufficiently long after release. TVmaze supplies a separate user average. Published scores never determine the order of picks.
- **Discover's queries start from something.** "Well-known films of a year" takes Wikidata's query service over 20 seconds; "what shares its makers with this film" takes one. Unanchored starts use the bundled list.
- **Storage.** Dexie v2 retains the existing IndexedDB stores. The backup format remains version 1 and accepts files that predate deletion history.
- **Keyless metadata.** TMDB needs a personal key; Wikidata + Wikipedia give films (posters, cast, critics' scores with their date, subjects) and TVmaze gives series (episodes, air times, network vs streaming and its country) with no sign-up. A Wikidata YouTube id is used as a trailer only if marked as one or under ten minutes (some are the full film).
- **Be a good API citizen.** Wikimedia rate-limits clients (in 2026: about 200 requests a minute for browsers, at most 3 at once). Parde keeps to 3 concurrent requests, backs off on 429/503, fetches film metadata 50 at a time, and gets posters with the search itself. Imports resolve IMDb ids and exact titles with one Wikidata query per 100–150 rows.
- **Ordinary page scrolling, fixed tab bar.** The document scrolls (status-bar tap to top, Safari's toolbar collapsing), the header is sticky and the tab bar is `position: fixed` with safe-area padding. In Safari (not installed) the bar rides above Safari's own toolbar as it expands and collapses, like any website. An iOS 26 Home Screen app with a translucent status bar gets a viewport one status bar too short while a page is shorter than the screen ([WebKit bug 301108](https://bugs.webkit.org/show_bug.cgi?id=301108)); `html` is kept that much taller in standalone mode, capped at the screen. An earlier "the document never scrolls" shell triggered that bug on every page. The status-bar style is left as is: iOS applies a new one only after a reinstall, which would delete the collection.
- **Svelte 5 + Dexie + vite-plugin-pwa**, hash routing for GitHub Pages and offline use.
- **No runtime AI.** The readings ship with the app. Optional assistant prompts are generated on the device and shared only when you paste them elsewhere.
- Credits: Wikidata (CC0), Wikipedia (CC BY-SA), TVmaze (CC BY-SA). Posters belong to their rights holders.
