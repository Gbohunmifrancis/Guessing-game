/*
 * Unit tests for js/logic.js (question picking and ranking).
 *   node --test tests/
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const Logic = require(path.join(ROOT, "js/logic.js"));

function loadBank() {
  const sandbox = {};
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const f of ["js/bank.js", "data/questions-a-f.js", "data/questions-g-l.js", "data/questions-m-r.js", "data/questions-s-z.js", "data/global-a-f.js", "data/global-g-l.js", "data/global-m-r.js", "data/global-s-z.js", "data/hard-a-f.js", "data/hard-g-l.js", "data/hard-m-r.js", "data/hard-s-v.js", "data/hard-w-z.js", "data/photos.js"]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), sandbox, { filename: f });
  }
  return { bank: sandbox.LT_BANK, pictures: sandbox.LT_PICTURES };
}

// Small seeded random so failures are reproducible.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const { bank, pictures } = loadBank();
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const TIER = { "warm-up": 0, medium: 1, tricky: 2 };

for (const length of [10, 20]) {
  test(`every letter fills a ${length}-question game with no repeats`, () => {
    for (const letter of LETTERS) {
      for (const includePictures of [true, false]) {
        const qs = Logic.pickQuestions(bank, pictures, { letter, length, includePictures, usage: {}, random: seeded(7) });
        assert.equal(qs.length, length, `${letter} ${length}`);
        assert.equal(new Set(qs.map((q) => q.id)).size, length, `${letter}: repeated question`);
        assert.equal(new Set(qs.map((q) => Logic.fold(q.answer))).size, length, `${letter}: repeated answer`);
        for (const q of qs) {
          assert.equal(q.letter, letter);
          assert.equal(Logic.fold(q.answer)[0], letter.toLowerCase(), `${q.id} ${q.answer}`);
        }
        if (!includePictures) assert.ok(qs.every((q) => q.category !== "Picture"));
      }
    }
  });
}

test("text questions escalate from warm-up to tricky", () => {
  for (const letter of LETTERS) {
    const qs = Logic.pickQuestions(bank, pictures, { letter, length: 20, includePictures: true, usage: {}, random: seeded(3) });
    const tiers = qs.filter((q) => q.category !== "Picture").map((q) => TIER[q.difficulty]);
    const sorted = tiers.slice().sort((a, b) => a - b);
    assert.deepEqual(tiers, sorted, letter);
    assert.ok(tiers.includes(0) && tiers.includes(2), `${letter} has warm-up and tricky`);
    // Mostly hard: the hardest tier is the biggest share of every game.
    const count = (t) => tiers.filter((x) => x === t).length;
    assert.ok(count(2) > count(1) && count(2) > count(0), `${letter}: tricky is not the biggest tier`);
    assert.ok(count(0) <= 3, `${letter}: too many warm-ups (${count(0)})`);
  }
});

test("each game mixes universal and Nigeria/Africa questions", () => {
  for (const letter of LETTERS) {
    const qs = Logic.pickQuestions(bank, pictures, { letter, length: 20, includePictures: true, usage: {}, random: seeded(11) });
    const text = qs.filter((q) => q.category !== "Picture");
    const regional = text.filter(Logic.isRegional).length;
    assert.ok(regional >= 1, `${letter}: no Nigeria/Africa questions`);
    assert.ok(regional < text.length / 2, `${letter}: too many regional (${regional}/${text.length})`);
  }
});

test("picture rounds are about a sixth of the game and spread out", () => {
  const qs = Logic.pickQuestions(bank, pictures, { letter: "C", length: 20, includePictures: true, usage: {}, random: seeded(5) });
  const positions = qs.map((q, i) => (q.category === "Picture" ? i : -1)).filter((i) => i >= 0);
  assert.equal(positions.length, 3);
  for (let i = 1; i < positions.length; i++) assert.ok(positions[i] - positions[i - 1] >= 2, "pictures bunched together");
  const ten = Logic.pickQuestions(bank, pictures, { letter: "C", length: 10, includePictures: true, usage: {}, random: seeded(5) });
  assert.equal(ten.filter((q) => q.category === "Picture").length, 2);
});

test("the next game on the same letter avoids the last game's questions", () => {
  for (const letter of LETTERS) {
    const usage = {};
    const random = seeded(21);
    const first = Logic.pickQuestions(bank, pictures, { letter, length: 10, includePictures: true, usage, random });
    const second = Logic.pickQuestions(bank, pictures, { letter, length: 10, includePictures: true, usage, random });
    const firstIds = new Set(first.map((q) => q.id));
    const repeats = second.filter((q) => firstIds.has(q.id));
    assert.equal(repeats.length, 0, `${letter}: repeated ${repeats.map((q) => q.id)}`);
  }
});

test("back-to-back 20-question games repeat as little as the bank allows", () => {
  for (const letter of LETTERS) {
    const usage = {};
    const random = seeded(9);
    const first = Logic.pickQuestions(bank, pictures, { letter, length: 20, includePictures: true, usage, random });
    const second = Logic.pickQuestions(bank, pictures, { letter, length: 20, includePictures: true, usage, random });
    const firstIds = new Set(first.map((q) => q.id));
    const repeats = second.filter((q) => firstIds.has(q.id)).length;
    const distinct = new Set([...bank[letter], ...(pictures[letter] || [])].map((q) => Logic.fold(q.answer))).size;
    const unused = distinct - 20;
    // Every question not used in game one should come back in game two.
    assert.ok(20 - repeats >= Math.min(20, unused) - 2, `${letter}: ${repeats} repeats with ${unused} unused`);
  }
});

test("rankPlayers gives tied players the same rank", () => {
  const ranked = Logic.rankPlayers([
    { id: "a", name: "Ada", score: 3 },
    { id: "b", name: "Bola", score: 5 },
    { id: "c", name: "Chidi", score: 3 },
    { id: "d", name: "Dayo", score: 1 }
  ]);
  assert.deepEqual(
    ranked.map((r) => [r.name, r.rank]),
    [
      ["Bola", 1],
      ["Ada", 2],
      ["Chidi", 2],
      ["Dayo", 4]
    ]
  );
});

test("winners returns everyone on the top score", () => {
  const players = [
    { id: "a", name: "Ada", score: 4 },
    { id: "b", name: "Bola", score: 4 },
    { id: "c", name: "Chidi", score: 2 }
  ];
  assert.deepEqual(Logic.winners(players).map((p) => p.name), ["Ada", "Bola"]);
  assert.deepEqual(Logic.winners([{ id: "x", name: "Xi", score: 0 }]).map((p) => p.name), ["Xi"]);
  assert.deepEqual(Logic.winners([]), []);
});
