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

// A control can be scrolled into view without the sticky top bar covering it.
async function reachable(page, selector) {
  return page.evaluate((sel) => {
    const bar = document.getElementById("topbar");
    return Array.from(document.querySelectorAll(sel)).every((el) => {
      el.scrollIntoView({ block: "nearest" });
      const r = el.getBoundingClientRect();
      if (!r.width) return true;
      const top = bar.hidden ? 0 : bar.getBoundingClientRect().bottom;
      return r.top >= top - 0.5 && r.bottom <= window.innerHeight + 0.5;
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
  check(await reachable(page, "#btn-confirm, .pick-btn"), "scoring controls reachable");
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
  check(await reachable(page, "#btn-start"), "Start button reachable");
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
  check(await reachable(page, ".final-actions .btn"), "final buttons reachable");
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
  let shotPhoto = false;
  for (let i = 0; i < 20; i++) {
    if ((await page.locator(".photo img").count()) > 0) {
      sawPicture = true;
      const img = page.locator(".photo img");
      await img.evaluate((el) => (el.complete ? null : new Promise((r) => el.addEventListener("load", r, { once: true }))));
      const box = await img.evaluate((el) => ({ w: el.naturalWidth, h: el.getBoundingClientRect().height, vh: innerHeight }));
      check(box.w > 0, `photo ${i + 1} loads`);
      check(box.h >= box.vh * 0.2, `photo ${i + 1} is big on screen (${Math.round(box.h)}px of ${box.vh})`);
      if (label === "desktop" && !shotPhoto) {
        shotPhoto = true;
        await page.waitForTimeout(1500); // let the entrance animation and confetti settle
        await shot(page, `${label}-6-photo`);
      }
    }
    await playQuestion(page, i % 3 === 0 ? "Chidi" : "nobody");
    if (i < 19) await page.click("#btn-next");
  }
  check(sawPicture, "photo rounds appear in a 20-question game");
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

  check(errors.length === 0, "no console errors: " + errors.join(" | "));
  await browser.close();
}



(async () => {
  await run({ width: 1440, height: 900 }, "desktop");
  await run({ width: 390, height: 844 }, "phone");
  console.log(`\n${passes} checks passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
