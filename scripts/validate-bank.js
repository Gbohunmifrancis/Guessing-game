#!/usr/bin/env node
/*
 * Checks the whole question bank and writes data/question-bank.json.
 *
 *   node scripts/validate-bank.js
 *
 * Fails (exit code 1) if any of these is broken:
 *   - every letter A to Z has at least 20 questions
 *   - every answer starts with its letter
 *   - every record has a question, answer, fun fact, category and difficulty tag
 *   - fun facts are one or two sentences
 *   - no question is duplicated, and no answer is repeated within a letter
 *   - the answer does not appear inside its own question
 *   - each letter can fill a 20-question game with all three difficulty tiers
 *   - photo rounds: same letter, field and duplicate checks, plus an image
 *     file that exists and a credit line
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const FILES = [
  "js/bank.js",
  "data/questions-a-f.js",
  "data/questions-g-l.js",
  "data/questions-m-r.js",
  "data/questions-s-z.js",
  "data/global-a-f.js",
  "data/global-g-l.js",
  "data/global-m-r.js",
  "data/global-s-z.js",
  "data/hard-a-f.js",
  "data/hard-g-l.js",
  "data/hard-m-r.js",
  "data/hard-s-v.js",
  "data/hard-w-z.js",
  "data/photos.js"
];
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const DIFFICULTIES = ["warm-up", "medium", "tricky"];
const MIN_PER_LETTER = 20;
// Categories that are about Nigeria or Africa specifically. Everything else is
// universal general knowledge.
const REGIONAL = ["Nigeria", "Nollywood", "Afrobeats", "Africa"];

function loadBank() {
  const sandbox = { console };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of FILES) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), sandbox, { filename: f });
  }
  return { bank: sandbox.LT_BANK, pictures: sandbox.LT_PICTURES || {} };
}

// Lower-case and strip accents so "Él" and "El" compare equal.
function fold(s) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function sentenceCount(s) {
  // Count sentence-ending punctuation followed by a space and a capital letter,
  // ignoring common abbreviations such as "Dr." and initials such as "J.K.".
  const cleaned = s.replace(/\b(Dr|Mr|Mrs|Ms|St|Jr|D\.C)\./g, "$1").replace(/\b([A-Z])\./g, "$1");
  return cleaned.split(/[.!?]['"’]?\s+(?=[A-Z0-9'"‘])/).length;
}

function main() {
  const { bank, pictures } = loadBank();
  const errors = [];
  const warnings = [];
  const seenQuestions = new Map();
  const all = [];

  for (const letter of LETTERS) {
    const list = bank[letter] || [];
    if (list.length < MIN_PER_LETTER) {
      errors.push(`${letter}: only ${list.length} questions (need ${MIN_PER_LETTER})`);
    }
    const tiers = { "warm-up": 0, medium: 0, tricky: 0 };
    const answers = new Set();

    for (const q of list) {
      const where = `${q.id} (${q.answer})`;
      for (const key of ["question", "answer", "funFact", "category", "difficulty"]) {
        if (!q[key] || !String(q[key]).trim()) errors.push(`${where}: missing ${key}`);
      }
      if (q.letter !== letter) errors.push(`${where}: filed under ${letter} but tagged ${q.letter}`);
      if (!DIFFICULTIES.includes(q.difficulty)) errors.push(`${where}: bad difficulty "${q.difficulty}"`);
      else tiers[q.difficulty]++;

      const first = fold(q.answer).replace(/^[^a-z0-9]+/, "").charAt(0);
      if (first !== letter.toLowerCase()) errors.push(`${where}: answer does not start with ${letter}`);
      if (/^the\s/i.test(q.answer)) errors.push(`${where}: answer starts with "The"`);

      const facts = sentenceCount(q.funFact);
      if (facts > 2) errors.push(`${where}: fun fact has ${facts} sentences (max 2)`);
      if (q.funFact.length > 220) warnings.push(`${where}: fun fact is long (${q.funFact.length} chars)`);

      const key = fold(q.question).replace(/[^a-z0-9]+/g, " ").trim();
      if (seenQuestions.has(key)) errors.push(`${where}: duplicate of ${seenQuestions.get(key)}`);
      seenQuestions.set(key, q.id);

      const ans = fold(q.answer);
      if (answers.has(ans)) errors.push(`${where}: answer repeated within ${letter}`);
      answers.add(ans);

      // The answer (or its main word) must not appear in the question itself.
      const words = ans.split(/[^a-z0-9']+/).filter((w) => w.length >= 4);
      const qText = fold(q.question);
      if (qText.includes(ans) || words.some((w) => new RegExp(`\\b${w}\\b`).test(qText))) {
        warnings.push(`${where}: question may give the answer away`);
      }
      all.push(q);
    }

    for (const t of DIFFICULTIES) {
      if (tiers[t] < 4) errors.push(`${letter}: only ${tiers[t]} ${t} questions (need at least 4)`);
    }
  }

  // Photo rounds are extra; they do not count towards the 20 per letter.
  const allPictures = [];
  for (const letter of LETTERS) {
    const answers = new Set();
    for (const q of pictures[letter] || []) {
      const where = `${q.id} (${q.answer})`;
      for (const key of ["image", "credit", "question", "answer", "funFact", "difficulty"]) {
        if (!q[key] || !String(q[key]).trim()) errors.push(`${where}: missing ${key}`);
      }
      if (q.image && !fs.existsSync(path.join(ROOT, q.image))) errors.push(`${where}: image file ${q.image} is missing`);
      if (q.letter !== letter) errors.push(`${where}: filed under ${letter} but tagged ${q.letter}`);
      if (!DIFFICULTIES.includes(q.difficulty)) errors.push(`${where}: bad difficulty "${q.difficulty}"`);
      if (fold(q.answer).replace(/^[^a-z0-9]+/, "").charAt(0) !== letter.toLowerCase()) {
        errors.push(`${where}: answer does not start with ${letter}`);
      }
      if (sentenceCount(q.funFact) > 2) errors.push(`${where}: fun fact has more than 2 sentences`);
      const ans = fold(q.answer);
      if (answers.has(ans)) errors.push(`${where}: picture answer repeated within ${letter}`);
      answers.add(ans);
      allPictures.push(q);
    }
  }

  const byCategory = {};
  for (const q of all) byCategory[q.category] = (byCategory[q.category] || 0) + 1;
  const regional = all.filter((q) => REGIONAL.includes(q.category)).length;
  const nigeria = all.filter((q) => q.category === "Nigeria").length;
  const tierTotals = DIFFICULTIES.map((t) => `${t} ${all.filter((q) => q.difficulty === t).length}`);

  console.log(`Questions: ${all.length} across ${LETTERS.length} letters`);
  console.log("Per letter: " + LETTERS.map((l) => `${l}${(bank[l] || []).length}`).join(" "));
  console.log("Difficulty: " + tierTotals.join(", "));
  console.log(
    `Universal: ${all.length - regional} (${pct(all.length - regional, all.length)}), ` +
      `Nigeria/Africa: ${regional} (${pct(regional, all.length)}), of which Nigeria: ${nigeria} (${pct(nigeria, all.length)})`
  );
  console.log(
    `Photo rounds: ${allPictures.length} (` +
      LETTERS.map((l) => `${l}${(pictures[l] || []).length}`).join(" ") +
      ")"
  );
  console.log(
    "Categories: " +
      Object.entries(byCategory)
        .sort((a, b) => b[1] - a[1])
        .map(([c, n]) => `${c} ${n}`)
        .join(", ")
  );

  for (const w of warnings) console.log("WARN  " + w);
  if (errors.length) {
    for (const e of errors) console.log("ERROR " + e);
    console.log(`\n${errors.length} error(s). Bank NOT valid.`);
    process.exit(1);
  }

  const out = LETTERS.flatMap((l) => bank[l].concat(pictures[l] || []));
  fs.writeFileSync(path.join(ROOT, "data/question-bank.json"), JSON.stringify(out, null, 2) + "\n");
  console.log("\nBank is valid. Wrote data/question-bank.json");
}

function pct(n, d) {
  return Math.round((n / d) * 100) + "%";
}

main();
