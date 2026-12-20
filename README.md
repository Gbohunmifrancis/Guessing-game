# Letter Trivia

A party trivia game for one shared screen: a TV, a laptop or a phone passed around the room. The host picks one letter and every answer in the game starts with it.

Open `index.html` in any browser. No install, no build step and no internet needed.

## How to play

1. **Set up.** Add each player's name (Edit and Remove are next to each name), pick a letter from A to Z, and choose 10 or 20 questions. The game remembers names and settings for next time.
2. **Ask.** The letter fills the screen with the question beside it. The answer stays hidden. There's no timer, so take as long as you like.
3. **Reveal.** Tap **Reveal Answer** to show the answer and a fun fact.
4. **Score.** Tap who shouted it first, or **Nobody got it**, then **Confirm**. That player gets one point.
5. **Next.** A 5-second countdown starts the next question. You can **Pause**, **Resume** or skip with **Next question now**.
6. **Finish.** The final screen ranks everyone. Tied players share a rank, and a tie for first is announced as a tie. Choose **Play again** (same letter, new questions, scores reset), **Change letter** or **Change players**.

**Quit** and **Scores** stay in the top bar during a game. Quitting asks for confirmation first. **Full screen** in the top corner fills a TV or laptop screen; every screen is laid out to fit the window without scrolling.

Keyboard shortcuts for the host:
- Enter or Space: the main button on screen
- 1 to 9: pick a player
- 0: Nobody got it
- P: pause or resume
- Esc: close a panel

### Photo rounds

In about one round in six, a real photograph fills the screen: a landmark, a painting, a historical figure, an animal, a city or a natural wonder. The room names what it shows, and the answer still starts with the game's letter. After the reveal, a line credits the photographer and the licence. You can switch photo rounds off on the setup screen.

The 156 photos (six per letter) are freely licensed images from Wikimedia Commons, saved in `images/` so the game works offline. `images/CREDITS.md` lists every photo with its author, licence and source page.

## The question bank

- 1,142 questions across all 26 letters, with at least 41 per letter, including Q, X and Z, plus the photo rounds.
- About 84% are universal general knowledge from around the world (science, geography, history, literature, art, music, film, sport, technology, economics, philosophy, mythology, food). The rest are about Nigeria and Africa.
- Every game is mixed: about a fifth Nigeria or Africa, and the rest global.
- Questions are pitched hard, at university graduates: the top tier is a strong pub quiz's final round (Akhmatova's 'Requiem', the Nash equilibrium, Xuanzang's pilgrimage).
- Each question is tagged **warm-up**, **medium** or **tricky**. A game is about 15% warm-up, 40% medium and 45% tricky, in that order. The hardest tier is in `data/hard-*.js`.
- Within a game there are no repeated questions or answers. The next game on the same letter uses the least recently played questions first.

Questions live in `data/questions-*.js`, `data/global-*.js` and `data/hard-*.js`. Each row is:

```js
// [difficulty W|M|T, category, question, answer, fun fact]
["T", "Mathematics", "What name is given to a situation in a game where no player can do better by changing only their own strategy?", "Nash equilibrium", "..."]
```

Photo rounds live in `data/photos.js`, which `scripts/build-photos.py` writes from manifests of Commons files. Firecrawl reads each file's Commons page, and `scripts/commons-meta.py` takes the licence and author from it. Wikimedia often refuses direct downloads from cloud machines, so the images come from Firecrawl screenshots of Commons' full-screen viewer: `scripts/crop-screenshot.py <job export.json>` cuts the photo out of each screenshot (dropping the viewer's caption bar, which can name the answer) and saves it as `images/<letter>-<nn>.jpg`. Then `scripts/build-photos.py write <manifests>` writes `data/photos.js` and `images/CREDITS.md`. Its `download` command fetches the images directly instead, where Wikimedia allows it.

After editing, run the checker:

```bash
npm run validate
```

It fails if any letter has fewer than 20 questions, an answer doesn't start with its letter, or a photo round's image file is missing. It also fails on a missing field, a fun fact longer than two sentences, a duplicate question or answer, or a letter that can't fill a 20-question game across all three difficulty levels. It warns when a question might give its answer away. It also writes `data/question-bank.json`, which has every question in the brief's format (`letter`, `question`, `answer`, `funFact`, `category`, `difficulty`).

## Development

```bash
npm install          # Playwright, only needed for the play-through
npm run check        # validate the bank, unit tests, full browser play-through
```

- `npm test`: unit tests for question picking and ranking (`tests/logic.test.js`).
- `npm run playtest`: plays two complete games on desktop and phone sizes in Chromium. It checks every step of the flow above. Set `SCREENSHOTS=1` to save screenshots to `screenshots/`.

Files:
- `js/logic.js`: question picking and ranking, with no DOM code
- `js/app.js`: the screens
- `css/style.css`: the look

The typeface is Bricolage Grotesque, under the SIL Open Font License (`fonts/OFL-LICENSE.txt`). It is embedded in `css/font.css` so it also loads when the page is opened from disk; regenerate that file with `npm run font`.
