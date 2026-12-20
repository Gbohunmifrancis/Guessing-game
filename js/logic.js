/*
 * Pure game logic: choosing questions and ranking players.
 * No DOM access, so it can be tested in Node as well as used in the browser.
 */
(function (root) {
  "use strict";

  // Categories that are about Nigeria or Africa. Everything else is universal.
  var REGIONAL = { Nigeria: 1, Nollywood: 1, Afrobeats: 1, Africa: 1 };
  var REGIONAL_SHARE = 0.2; // about a fifth Nigeria/Africa per game, the rest global
  var PICTURE_SHARE = 0.15; // 2 picture rounds in 10, 3 in 20
  var TIER_ORDER = ["warm-up", "medium", "tricky"];

  function isRegional(q) {
    return !!REGIONAL[q.category];
  }

  function fold(s) {
    return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  }

  function shuffle(list, random) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(random() * (i + 1));
      var t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  // Least recently used first; never-used questions (0) come first of all.
  // Shuffling before a stable sort breaks ties at random.
  function freshestFirst(list, usage, random) {
    return shuffle(list, random).sort(function (a, b) {
      return (usage[a.id] || 0) - (usage[b.id] || 0);
    });
  }

  /*
   * Pick the questions for one game.
   *   bank, pictures: { letter: [records] }
   *   opts: { letter, length, includePictures, usage, random }
   * usage maps question id -> number of the last game it was served in, and
   * usage.__game holds the last game number. It is updated in place.
   * Returns the ordered list of questions.
   */
  function pickQuestions(bank, pictures, opts) {
    var random = opts.random || Math.random;
    var usage = opts.usage || {};
    var length = opts.length;
    var text = (bank[opts.letter] || []).slice();
    var pics = opts.includePictures ? (pictures[opts.letter] || []).slice() : [];

    var chosen = [];
    var usedAnswers = {};

    // Picture rounds first, so a text question can't take their answer.
    // A picture shown in the previous game is skipped; there are only a few
    // per letter, so the game gets fewer picture rounds instead of a repeat.
    var picked = [];
    var wantPics = Math.round(length * PICTURE_SHARE);
    var lastGame = usage.__game || 0;
    freshestFirst(pics, usage, random).forEach(function (p) {
      var justPlayed = lastGame > 0 && usage[p.id] === lastGame;
      if (picked.length < wantPics && !justPlayed && !usedAnswers[fold(p.answer)]) {
        picked.push(p);
        usedAnswers[fold(p.answer)] = true;
      }
    });
    var textCount = Math.min(
      text.filter(function (q) {
        return !usedAnswers[fold(q.answer)];
      }).length,
      length - picked.length
    );

    var targets = {
      // Mostly hard: a short warm-up, then medium, then the hardest tier.
      "warm-up": Math.round(textCount * 0.15),
      tricky: Math.round(textCount * 0.45)
    };
    targets.medium = textCount - targets["warm-up"] - targets.tricky;

    var regionalTarget = Math.round(textCount * REGIONAL_SHARE);
    var regionalCount = 0;

    function take(q) {
      chosen.push(q);
      usedAnswers[fold(q.answer)] = true;
      if (isRegional(q)) regionalCount++;
    }

    function available(q) {
      return chosen.indexOf(q) === -1 && !usedAnswers[fold(q.answer)];
    }

    function peek(queue) {
      while (queue.length && !available(queue[0])) queue.shift();
      return queue[0] || null;
    }

    // Fill each difficulty tier, alternating between Nigeria/Africa and
    // universal questions so every game is a mix of both. Freshness wins over
    // the mix: an unused question always beats a recently played one.
    TIER_ORDER.forEach(function (tier) {
      var pool = freshestFirst(
        text.filter(function (q) {
          return q.difficulty === tier;
        }),
        usage,
        random
      );
      var regional = pool.filter(isRegional);
      var universal = pool.filter(function (q) {
        return !isRegional(q);
      });
      for (var n = 0; n < targets[tier]; n++) {
        var wantRegional = regionalCount < Math.round((chosen.length + 1) * REGIONAL_SHARE) && regionalCount < regionalTarget;
        var first = peek(wantRegional ? regional : universal);
        var second = peek(wantRegional ? universal : regional);
        var q = first;
        if (!q || (second && (usage[second.id] || 0) < (usage[q.id] || 0))) q = second;
        // Rather than repeat last game's question, leave the slot for the
        // top-up below, which takes an unplayed question from any tier.
        if (!q || (lastGame > 0 && usage[q.id] === lastGame)) break;
        (q === first ? (wantRegional ? regional : universal) : wantRegional ? universal : regional).shift();
        take(q);
      }
    });

    // If a tier ran short, top up from whatever is freshest.
    if (chosen.length < textCount) {
      var rest = freshestFirst(text.filter(available), usage, random);
      while (chosen.length < textCount && rest.length) {
        var r = rest.shift();
        if (available(r)) take(r);
      }
    }

    // Order: warm-up first, then medium, then tricky; shuffled within a tier.
    var ordered = [];
    TIER_ORDER.forEach(function (tier) {
      ordered = ordered.concat(
        shuffle(
          chosen.filter(function (q) {
            return q.difficulty === tier;
          }),
          random
        )
      );
    });

    // Spread picture rounds evenly through the game.
    picked.sort(function (a, b) {
      return TIER_ORDER.indexOf(a.difficulty) - TIER_ORDER.indexOf(b.difficulty);
    });
    var total = ordered.length + picked.length;
    picked.forEach(function (p, i) {
      var pos = Math.floor(((i + 1) * total) / (picked.length + 1));
      ordered.splice(Math.min(pos, ordered.length), 0, p);
    });

    var game = (usage.__game || 0) + 1;
    usage.__game = game;
    ordered.forEach(function (q) {
      usage[q.id] = game;
    });
    return ordered;
  }

  /*
   * Rank players highest score first. Tied players share a rank
   * (standard competition ranking: 1, 1, 3).
   */
  function rankPlayers(players) {
    var sorted = players.slice().sort(function (a, b) {
      return b.score - a.score;
    });
    var out = [];
    sorted.forEach(function (p, i) {
      var rank = i > 0 && p.score === sorted[i - 1].score ? out[i - 1].rank : i + 1;
      out.push({ id: p.id, name: p.name, score: p.score, rank: rank });
    });
    return out;
  }

  // Everyone who shares the top score. More than one means a tie.
  function winners(players) {
    if (!players.length) return [];
    var top = Math.max.apply(
      null,
      players.map(function (p) {
        return p.score;
      })
    );
    return players.filter(function (p) {
      return p.score === top;
    });
  }

  var api = {
    REGIONAL: REGIONAL,
    isRegional: isRegional,
    pickQuestions: pickQuestions,
    rankPlayers: rankPlayers,
    winners: winners,
    fold: fold
  };
  root.LT_Logic = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
