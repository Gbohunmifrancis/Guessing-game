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

### Picture rounds

About one question in five is a picture round, where emoji make up a picture puzzle (🔥 + 🦊 = Firefox). You can switch them off on the setup screen.

## The question bank

- 891 questions across all 26 letters, with at least 31 per letter, including Q, X and Z, plus 128 picture rounds.
- Over 80% are universal general knowledge from around the world (science, geography, history, literature, art, music, film, sport, technology, mythology, food). The rest are about Nigeria and Africa. The harder global questions are in `data/global-*.js`.
- Every game is mixed: about a fifth Nigeria or Africa, and the rest global.
- Questions are pitched at university graduates: not trivia-night easy, not pub-quiz-champion hard. The level was benchmarked against the FunTrivia Nigeria quizzes.
- Each question is tagged **warm-up**, **medium** or **tricky**. A game is about 20% warm-up, 40% medium and 40% tricky, in that order.
- Within a game there are no repeated questions or answers. The next game on the same letter uses the least recently played questions first.

Questions live in `data/questions-*.js` and `data/global-*.js`, and picture rounds in `data/pictures.js`. Each row is:

```js
// [difficulty W|M|T, category, question, answer, fun fact]
["M", "Science", "Which gas do plants take in from the air to make food?", "Carbon dioxide", "..."]
```

After editing, run the checker:

```bash
npm run validate
```

It fails if any letter has fewer than 20 questions or an answer doesn't start with its letter. It also fails on a missing field, a fun fact longer than two sentences, a duplicate question or answer, or a letter that can't fill a 20-question game across all three difficulty levels. It warns when a question might give its answer away. It also writes `data/question-bank.json`, which has every question in the brief's format (`letter`, `question`, `answer`, `funFact`, `category`, `difficulty`).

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
