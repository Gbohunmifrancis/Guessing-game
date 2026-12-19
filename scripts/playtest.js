#!/usr/bin/env node
/*
 * Plays the whole game in a real browser and checks the acceptance list.
 *   node scripts/playtest.js            (needs Playwright with Chromium)
 * Screenshots go to ./screenshots/ when SCREENSHOTS=1 is set.
 */
"use strict";
const path = require("path");
const fs = require("fs");
const { chromium } = require("playwright");

const URL = "file://" + path.join(__dirname, "..", "index.html");
const SHOTS = process.env.SCREENSHOTS ? path.join(__dirname, "..", "screenshots") : null;
let failures = 0;
let passes = 0;

function check(cond, message) {
  if (cond) {
    passes++;
  } else {
    failures++;
    console.log("  FAIL " + message);
  }
}

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + ".png") });
}

const appState = (page) => page.evaluate(() => {
  const s = window.LT_App.state;
  const q = s.questions[s.index];
  return { screen: s.screen, index: s.index, total: s.questions.length, letter: s.letter, answer: q && q.answer, qLetter: q && q.letter, ids: s.questions.map((x) => x.id), scores: s.players.map((p) => [p.name, p.score]) };
});

// Element boxes must not overlap the music dock.
async function clearOfDock(page, selector) {
  return page.evaluate((sel) => {
    const dock = document.getElementById("music-dock");
    if (dock.hidden) return true;
    const d = dock.getBoundingClientRect();
    return Array.from(document.querySelectorAll(sel)).every((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width) return true;
      return r.bottom <= d.top + 0.5 || r.top >= d.bottom;
    });
  }, selector);
}

async function playQuestion(page, award) {
  const before = await appState(page);
  // The answer stays hidden until Reveal.
  check((await page.locator(".answer-text").count()) === 0, "answer hidden before reveal");
  check((await page.locator("#topbar-progress").innerText()).includes(`Question ${before.index + 1} of ${before.total}`), "progress shows question number");
  // No auto-advance: wait and make sure nothing moved.
  await page.waitForTimeout(150);
  check((await appState(page)).index === before.index && (await appState(page)).screen === "question", "no auto-advance on a question");
  await page.click("#btn-reveal");
  const answer = await page.locator(".answer-text").innerText();
  check(answer.trim().length > 0, "answer shown after reveal");
  check(answer.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().startsWith(before.letter), `answer "${answer}" starts with ${before.letter}`);
  check((await page.locator(".funfact").innerText()).length > 10, "fun fact shown");
  check(await page.locator("#btn-confirm").isDisabled(), "Confirm disabled until a pick");
  if (award === "nobody") await page.click(".pick-btn--nobody");
  else await page.click(`.pick-btn[data-player] >> text=${award}`);
  check(await clearOfDock(page, "#btn-confirm, .pick-btn"), "scoring controls clear of the music dock");
  await page.click("#btn-confirm");
}

async function setupPlayers(page, names) {
  for (const n of names) {
    await page.fill("#new-player", n);
    await page.keyboard.press("Enter");
  }
}

async function run(viewport, label) {
  console.log(`\n${label} (${viewport.width}x${viewport.height})`);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(URL);

  // ----- setup -----
  check(await page.locator("#btn-start").isDisabled(), "Start disabled with no players");
  await page.click("form.add-player button[type=submit], .add-player .btn");
  check((await page.locator("#setup-msg").innerText()).length > 0, "blank name rejected with a message");
  await setupPlayers(page, ["Ada", "Bola", "Chidi", "Temp"]);
  check((await page.locator(".player-row").count()) === 4, "four players added");
  // Edit Bola -> Bolu
  await page.locator(".player-row", { hasText: "Bola" }).locator(".row-edit").click();
  await page.locator(".player-row.is-editing input").fill("Bolu");
  await page.keyboard.press("Enter");
  check((await page.locator(".player-row", { hasText: "Bolu" }).count()) === 1, "player renamed");
  // Remove Temp
  await page.locator(".player-row", { hasText: "Temp" }).locator(".row-remove").click();
  check((await page.locator(".player-row").count()) === 3, "player removed");
  await page.click('.letter-btn[data-letter="C"]');
  check((await page.getAttribute('.letter-btn[data-letter="C"]', "aria-pressed")) === "true", "letter C selected");
  await shot(page, `${label}-1-setup`);
  check(await clearOfDock(page, "#btn-start"), "Start button clear of the music dock");
  await page.click("#btn-start");

  // ----- game one: 10 questions on C -----
  let s = await appState(page);
  check(s.total === 10, "default length is 10");
  check(s.ids.every((id) => id.includes("C-")), "every question is for C");
  await shot(page, `${label}-2-question`);
  // Script a tie: Ada and Bolu get 4 each, Chidi 1, one nobody.
  const plan = ["Ada", "Bolu", "Ada", "Bolu", "nobody", "Ada", "Bolu", "Chidi", "Ada", "Bolu"];
  for (let i = 0; i < plan.length; i++) {
    await playQuestion(page, plan[i]);
    if (i === 0) await shot(page, `${label}-3-countdown`);
    s = await appState(page);
    if (i < plan.length - 1) {
      check(s.screen === "countdown", "countdown after scoring");
      if (i === 0) {
        // Pause holds the clock, Resume restarts it, Next skips.
        await page.click("#btn-pause");
        const held = await page.locator("#count-num").innerText();
        await page.waitForTimeout(1300);
        check((await page.locator("#count-num").innerText()) === held && (await appState(page)).screen === "countdown", "pause holds the countdown");
        check((await page.locator("#btn-pause").innerText()) === "Resume", "pause button reads Resume");
        await page.click("#btn-pause");
        await page.waitForFunction(() => window.LT_App.state.screen === "question", null, { timeout: 7000 });
        check(true, "countdown runs out and moves on after resume");
      } else if (i === 1) {
        // Scores panel opens mid-countdown and pauses it.
        await page.click("#btn-scores");
        check(await page.locator("#scores-panel").isVisible(), "scores panel opens");
        await page.waitForTimeout(400);
        await page.click("#btn-scores-close");
        await page.click("#btn-next");
      } else {
        await page.click("#btn-next");
      }
      check((await appState(page)).index === i + 1, "next question loaded");
    }
  }
  s = await appState(page);
  check(s.screen === "final", "final screen after the last question");
  const title = await page.locator(".final-title").innerText();
  const sub = await page.locator(".final-sub").innerText();
  check(/tie/i.test(title) && sub.includes("Ada") && sub.includes("Bolu"), `tie named: "${title}" / "${sub}"`);
  const ranks = await page.locator(".final .score-rank").allInnerTexts();
  check(ranks.join(",") === "1,1,3", `tied players share a rank (${ranks})`);
  check(await clearOfDock(page, ".final-actions .btn"), "final buttons clear of the music dock");
  await shot(page, `${label}-4-final`);

  // ----- play again: same letter, fresh questions, scores reset -----
  const firstIds = s.ids;
  await page.click("#btn-again");
  s = await appState(page);
  check(s.screen === "question" && s.index === 0, "play again starts at question 1");
  check(s.scores.every(([, sc]) => sc === 0), "scores reset");
  check(s.ids.every((id) => id.includes("C-")), "still letter C");
  check(s.ids.filter((id) => firstIds.includes(id)).length === 0, "no questions repeated from the last game");

  // ----- quit needs confirmation -----
  await page.click("#btn-quit");
  check(await page.locator("#confirm-panel").isVisible(), "quit asks for confirmation");
  await shot(page, `${label}-5-confirm`);
  await page.click("#btn-keep");
  check((await appState(page)).screen === "question" && (await page.locator("#confirm-panel").isHidden()), "keep playing returns to the game");
  await page.click("#btn-quit");
  await page.click("#btn-quit-confirm");
  check((await appState(page)).screen === "setup", "quit goes to setup");
  check((await page.locator(".player-row").count()) === 3, "players kept after quitting");

  // ----- change letter, 20 questions, a single winner -----
  await page.click('.letter-btn[data-letter="Z"]');
  await page.click('.seg-btn[data-length="20"]');
  await page.click("#btn-start");
  s = await appState(page);
  check(s.total === 20 && s.ids.every((id) => id.includes("Z-")), "20 questions, all on Z");
  let sawPicture = false;
  for (let i = 0; i < 20; i++) {
    if ((await page.locator(".picture").count()) > 0) {
      sawPicture = true;
      if (label === "desktop") await shot(page, `${label}-6-picture`);
    }
    await playQuestion(page, i % 3 === 0 ? "Chidi" : "nobody");
    if (i < 19) await page.click("#btn-next");
  }
  check(sawPicture, "picture rounds appear in a 20-question game");
  check((await page.locator(".final-title").innerText()).includes("Chidi"), "single winner named");

  // ----- restart from the confirm panel -----
  await page.click("#btn-change-letter");
  await page.click('.letter-btn[data-letter="Q"]');
  await page.click("#btn-start");
  await page.click("#btn-reveal");
  await page.click(".pick-btn--nobody");
  await page.click("#btn-confirm");
  await page.click("#btn-quit");
  await page.click("#btn-restart");
  s = await appState(page);
  check(s.screen === "question" && s.index === 0 && s.ids.every((id) => id.includes("Q-")), "restart gives a fresh game on Q");

  // ----- settings survive a reload -----
  await page.reload();
  check((await page.locator(".player-row").count()) === 3, "players remembered after reload");

  // ----- music switch hides the dock -----
  await page.click('label[for="toggle-music"], #toggle-music + .switch-track');
  check(await page.locator("#music-dock").isHidden(), "music switch hides the player");
  await page.click('label[for="toggle-music"], #toggle-music + .switch-track');
  check(await page.locator("#music-dock").isVisible(), "music switch shows the player again");
  check((await page.locator(".dock-start").count()) === 1, "Play Asake button still there after toggling");

  check(errors.length === 0, "no console errors: " + errors.join(" | "));
  await browser.close();
}


// The music player, against a stand-in for the YouTube IFrame API so it can be
// checked offline. The stand-in refuses to embed the second video, as YouTube
// does for some uploads, to check that the player skips it.
const FAKE_YT = `
  window.__yt = { created: 0, volume: null, loaded: [], playing: false };
  window.YT = {
    PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2 },
    Player: function (el, opts) {
      __yt.created++;
      var frame = document.createElement("iframe");
      frame.id = "yt-player";
      el.replaceWith(frame);
      var self = this, ev = opts.events;
      function load(id) {
        __yt.loaded.push(id);
        setTimeout(function () {
          if (id === "_u4_iWCvZ5c") return ev.onError({ data: 150 });
          __yt.playing = true;
          ev.onStateChange({ data: 1 });
        }, 20);
      }
      this.setVolume = function (v) { __yt.volume = v; };
      this.mute = function () { __yt.muted = true; };
      this.unMute = function () { __yt.muted = false; };
      this.playVideo = function () { __yt.playing = true; ev.onStateChange({ data: 1 }); };
      this.pauseVideo = function () { __yt.playing = false; ev.onStateChange({ data: 2 }); };
      this.loadVideoById = load;
      this.destroy = function () { frame.remove(); };
      this.end = function () { ev.onStateChange({ data: 0 }); };
      window.__player = this;
      setTimeout(function () { ev.onReady({ target: self }); load(opts.videoId); }, 10);
    }
  };
  window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
`;

async function music(viewport) {
  console.log("\nmusic player (stand-in YouTube API)");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport });
  let apiRequests = 0;
  await page.route("https://www.youtube.com/iframe_api", (route) => {
    apiRequests++;
    route.fulfill({ contentType: "text/javascript", body: FAKE_YT });
  });
  await page.goto(URL);
  await page.waitForTimeout(300);
  check(apiRequests === 0, "nothing loads from YouTube before a tap");
  await setupPlayers(page, ["Ada", "Bola"]);
  await page.click(".dock-start");
  await page.waitForFunction(() => window.__yt && window.__yt.playing);
  let yt = await page.evaluate(() => window.__yt);
  check(yt.volume >= 25 && yt.volume <= 35, `volume set to ${yt.volume}`);
  check((await page.locator(".dock-play").getAttribute("aria-label")) === "Pause music", "play button shows pause while playing");
  // Next skips the video that refuses to embed.
  await page.click(".dock-next");
  await page.waitForFunction(() => window.__yt.loaded.length >= 3);
  yt = await page.evaluate(() => window.__yt);
  check(yt.loaded.slice(-2).join() === "_u4_iWCvZ5c,MefXQvGTYtE", "unembeddable video skipped: " + yt.loaded);
  check((await page.locator(".dock-track").innerText()).includes("PBUY"), "track title follows the skip");
  // A finished track moves to the next one.
  await page.evaluate(() => window.__player.end());
  await page.waitForFunction(() => window.__yt.loaded.length >= 4);
  check((await page.locator(".dock-track").innerText()).includes("Remember"), "next track plays when one ends");
  // Mute and pause.
  await page.click(".dock-mute");
  check((await page.evaluate(() => window.__yt.muted)) === true, "mute works");
  await page.click(".dock-play");
  check((await page.evaluate(() => window.__yt.playing)) === false, "pause works");
  await page.click(".dock-play");
  // The player survives every screen change.
  await page.click("#btn-start");
  await page.click("#btn-reveal");
  await page.click(".pick-btn--nobody");
  await page.click("#btn-confirm");
  await page.click("#btn-next");
  check((await page.evaluate(() => window.__yt.created)) === 1 && (await page.locator("#yt-player").count()) === 1, "same player keeps going across screens");
  // Collapse keeps the video visible but smaller, and controls stay clear.
  const big = await page.locator(".dock-video").boundingBox();
  await page.click(".dock-collapse");
  await page.waitForTimeout(250);
  const small = await page.locator(".dock-video").boundingBox();
  check(small.width < big.width && small.width > 0, "collapse shrinks the video");
  check(await clearOfDock(page, "#btn-reveal, .topbar .chip-btn"), "game controls clear of the dock");
  await browser.close();
}

(async () => {
  await music({ width: 1280, height: 800 });
  await run({ width: 1440, height: 900 }, "desktop");
  await run({ width: 390, height: 844 }, "phone");
  console.log(`\n${passes} checks passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
