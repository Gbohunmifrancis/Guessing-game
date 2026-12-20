/*
 * Letter Trivia: the game moderator.
 * Screens: setup -> question (reveal + scoring) -> countdown -> ... -> final.
 */
(function () {
  "use strict";

  var Logic = window.LT_Logic;
  var BANK = window.LT_BANK;
  var PICTURES = window.LT_PICTURES || {};
  var LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  var STORE_KEY = "letter-trivia:v1";
  var COUNTDOWN_MS = 5000;
  var NOBODY = "nobody";

  var screenEl = document.getElementById("screen");
  var topbar = document.getElementById("topbar");
  var topbarProgress = document.getElementById("topbar-progress");
  var scoresPanel = document.getElementById("scores-panel");
  var confirmPanel = document.getElementById("confirm-panel");
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var saved = loadSaved();
  var nextId = 1;
  var state = {
    screen: "setup",
    players: (saved.players || []).map(makePlayer),
    letter: LETTERS.indexOf(saved.letter) >= 0 ? saved.letter : "C",
    length: saved.length === 20 ? 20 : 10,
    pictures: saved.pictures !== false,
    usage: saved.usage || {},
    questions: [],
    index: 0,
    revealed: false,
    selected: null,
    lastAward: undefined,
    editingId: null,
    setupMessage: ""
  };
  var countdown = { elapsed: 0, startedAt: 0, paused: false, autoPaused: false, raf: 0 };

  // ---------- storage ----------

  function loadSaved() {
    try {
      return JSON.parse(localStorage.getItem(STORE_KEY)) || {};
    } catch (e) {
      return {};
    }
  }

  function save() {
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify({
          players: state.players.map(function (p) {
            return p.name;
          }),
          letter: state.letter,
          length: state.length,
          pictures: state.pictures,
          usage: state.usage
        })
      );
    } catch (e) {
      /* private mode or storage full: the game still works */
    }
  }

  function makePlayer(name) {
    return { id: "p" + nextId++, name: name, score: 0 };
  }

  // ---------- tiny DOM helper ----------

  function h(tag, props) {
    var el = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }

  function append(el, kid) {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) return kid.forEach(function (k) {
      append(el, k);
    });
    el.appendChild(typeof kid === "string" || typeof kid === "number" ? document.createTextNode(String(kid)) : kid);
  }

  // Players with the same name get a number so the host can tell them apart.
  function displayName(p) {
    var same = state.players.filter(function (o) {
      return o.name.toLowerCase() === p.name.toLowerCase();
    });
    if (same.length < 2) return p.name;
    return p.name + " (" + (same.indexOf(p) + 1) + ")";
  }

  function plural(n, word) {
    return n + " " + word + (n === 1 ? "" : "s");
  }

  function listNames(names) {
    if (names.length <= 1) return names.join("");
    return names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
  }

  function tile(letter, cls) {
    return h("span", { class: "tile " + (cls || ""), "aria-hidden": "true" }, letter);
  }

  // ---------- rendering ----------

  function render(focusSelector) {
    stopCountdownLoop();
    screenEl.innerHTML = "";
    var inGame = state.screen !== "setup";
    document.body.dataset.screen = state.screen;
    if (inGame) renderTopbar();
    else topbarProgress.innerHTML = "";

    var view = { setup: viewSetup, question: viewQuestion, countdown: viewCountdown, final: viewFinal }[state.screen]();
    screenEl.appendChild(view);
    if (state.screen === "countdown") startCountdownLoop();

    var target = focusSelector && screenEl.querySelector(focusSelector);
    if (target) target.focus({ preventScroll: true });
    if (state.screen !== "setup") window.scrollTo(0, 0);
    // Once the answer is showing, keep the scoring buttons and Confirm on screen.
    if (state.screen === "question" && state.revealed) {
      var confirmBtn = document.getElementById("btn-confirm");
      if (confirmBtn) confirmBtn.scrollIntoView({ block: "nearest" });
    }
  }

  function renderTopbar() {
    topbarProgress.innerHTML = "";
    var total = state.questions.length;
    var label =
      state.screen === "final" ? "Final scores" : "Question " + Math.min(state.index + 1, total) + " of " + total;
    append(topbarProgress, [tile(state.letter, "tile--mini"), h("span", { text: label })]);
  }

  // ----- setup -----

  function viewSetup() {
    var root = h("section", { class: "setup" });

    var hero = h(
      "header",
      { class: "setup-hero" },
      h(
        "div",
        { class: "tile-row", "aria-hidden": "true" },
        [0, 1, 2, 3, 4].map(function () {
          return tile(state.letter);
        }),
        tile("?", "tile--coral")
      ),
      h("h1", { class: "setup-title", text: "Letter Trivia" }),
      h("p", {
        class: "setup-lede",
        text: "Pick one letter. Every answer in the game starts with it. Shout the answer first to win the point."
      })
    );

    // Players
    var nameInput = h("input", {
      type: "text",
      id: "new-player",
      class: "field",
      placeholder: "Type a name",
      autocomplete: "off",
      maxlength: "24",
      "aria-label": "New player's name"
    });
    var addForm = h(
      "form",
      {
        class: "add-player",
        onsubmit: function (e) {
          e.preventDefault();
          addPlayer(nameInput.value);
        }
      },
      nameInput,
      h("button", { type: "submit", class: "btn btn--teal", text: "Add" })
    );

    var list = h("ul", { class: "player-list", id: "player-list" });
    state.players.forEach(function (p) {
      list.appendChild(playerRow(p));
    });
    if (!state.players.length) {
      list.appendChild(h("li", { class: "player-empty", text: "No players yet. Add at least one name to start." }));
    }

    var players = h(
      "section",
      { class: "panel-block block-players", "aria-labelledby": "players-title" },
      h("h2", { id: "players-title", text: "Who's playing?" }),
      addForm,
      h("p", { class: "form-msg", id: "setup-msg", role: "status", text: state.setupMessage }),
      list
    );

    // Letter picker
    var grid = h("div", { class: "letter-grid", role: "group", "aria-labelledby": "letter-title" });
    LETTERS.forEach(function (l) {
      grid.appendChild(
        h("button", {
          type: "button",
          class: "letter-btn",
          "data-letter": l,
          "aria-pressed": l === state.letter ? "true" : "false",
          text: l,
          onclick: function () {
            state.letter = l;
            save();
            render('.letter-btn[data-letter="' + l + '"]');
          }
        })
      );
    });
    var letters = h(
      "section",
      { class: "panel-block block-letters", id: "letters", "aria-labelledby": "letter-title" },
      h("h2", { id: "letter-title", text: "Pick a letter" }),
      grid
    );

    // Options
    var options = h(
      "section",
      { class: "panel-block block-options", "aria-labelledby": "options-title" },
      h("h2", { id: "options-title", text: "Game" }),
      h(
        "div",
        { class: "segmented", role: "group", "aria-label": "Game length" },
        [10, 20].map(function (n) {
          return h("button", {
            type: "button",
            class: "seg-btn",
            "data-length": n,
            "aria-pressed": state.length === n ? "true" : "false",
            text: n + " questions",
            onclick: function () {
              state.length = n;
              save();
              render('.seg-btn[data-length="' + n + '"]');
            }
          });
        })
      ),
      toggle("toggle-pictures", "Photo rounds", "Name the landmark, painting, person or place in a real photo", state.pictures, function (on) {
        state.pictures = on;
        save();
      })
    );

    var canStart = state.players.length > 0;
    var start = h(
      "div",
      { class: "setup-start" },
      h(
        "p",
        { class: "start-summary" },
        canStart
          ? plural(state.length, "question") + " on " + state.letter + " for " + plural(state.players.length, "player")
          : "Add a player to start"
      ),
      h("button", {
        type: "button",
        class: "btn btn--primary btn--xl",
        id: "btn-start",
        disabled: !canStart,
        text: "Start game",
        onclick: startGame
      })
    );

    append(root, [hero, h("div", { class: "setup-grid" }, players, letters, options), start]);
    return root;
  }

  function toggle(id, label, hint, on, onChange) {
    var input = h("input", {
      type: "checkbox",
      id: id,
      class: "switch-input",
      role: "switch",
      checked: on,
      onchange: function () {
        onChange(input.checked);
      }
    });
    return h(
      "label",
      { class: "switch", for: id },
      input,
      h("span", { class: "switch-track", "aria-hidden": "true" }),
      h("span", { class: "switch-text" }, h("span", { class: "switch-label", text: label }), h("span", { class: "switch-hint", text: hint }))
    );
  }

  function playerRow(p) {
    if (state.editingId === p.id) {
      var input = h("input", {
        type: "text",
        class: "field field--inline",
        value: p.name,
        maxlength: "24",
        "aria-label": "Edit " + p.name + "'s name",
        "data-edit": p.id
      });
      var done = false;
      function commit(keep) {
        if (done) return;
        done = true;
        if (keep) {
          var name = input.value.trim();
          if (!name) {
            state.setupMessage = "Names can't be blank. " + p.name + " was kept.";
          } else {
            p.name = name;
            state.setupMessage = "";
          }
        }
        state.editingId = null;
        save();
        render('[data-row="' + p.id + '"] .row-edit');
      }
      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          commit(true);
        } else if (e.key === "Escape") {
          commit(false);
        }
      });
      input.addEventListener("blur", function () {
        commit(true);
      });
      return h("li", { class: "player-row is-editing", "data-row": p.id }, input);
    }
    return h(
      "li",
      { class: "player-row", "data-row": p.id },
      h("span", { class: "row-name", text: displayName(p) }),
      h("button", {
        type: "button",
        class: "row-btn row-edit",
        "aria-label": "Edit " + displayName(p),
        text: "Edit",
        onclick: function () {
          state.editingId = p.id;
          render('[data-edit="' + p.id + '"]');
        }
      }),
      h("button", {
        type: "button",
        class: "row-btn row-remove",
        "aria-label": "Remove " + displayName(p),
        text: "Remove",
        onclick: function () {
          state.players = state.players.filter(function (o) {
            return o !== p;
          });
          state.setupMessage = "";
          save();
          render("#new-player");
        }
      })
    );
  }

  function addPlayer(raw) {
    var name = String(raw || "").trim();
    if (!name) {
      state.setupMessage = "Type a name first. Blank names can't be added.";
      render("#new-player");
      return;
    }
    var dup = state.players.some(function (p) {
      return p.name.toLowerCase() === name.toLowerCase();
    });
    state.players.push(makePlayer(name));
    state.setupMessage = dup ? "There are two players called " + name + ". They're numbered so you can tell them apart." : "";
    save();
    render("#new-player");
  }

  // ----- question, reveal and scoring -----

  function viewQuestion() {
    var q = state.questions[state.index];
    var total = state.questions.length;
    var isPicture = q.category === "Picture";

    var progress = h(
      "ol",
      { class: "tile-row tile-row--progress", "aria-label": "Question " + (state.index + 1) + " of " + total },
      state.questions.map(function (_, i) {
        var cls = i < state.index ? "tile--done" : i === state.index ? "tile--coral" : "tile--todo";
        return h("li", { class: "tile tile--step " + cls }, i === state.index ? "?" : state.letter);
      })
    );

    var body = h(
      "div",
      { class: "stage-body" },
      progress,
      isPicture ? h("p", { class: "q-kind", text: "Photo round" }) : null,
      isPicture && q.image
        ? h("figure", { class: "photo" }, h("img", { src: q.image, alt: "Photo clue", decoding: "async" }))
        : null,
      isPicture && !q.image ? h("p", { class: "picture", role: "img", "aria-label": "Picture clue" }, q.picture) : null,
      h("h1", { class: "question" + (isPicture ? " question--picture" : ""), text: q.question })
    );

    if (!state.revealed) {
      body.appendChild(
        h("button", { type: "button", class: "btn btn--primary btn--xl", id: "btn-reveal", text: "Reveal Answer", onclick: reveal })
      );
    } else {
      body.appendChild(
        h(
          "div",
          { class: "answer", "aria-live": "polite" },
          h("p", { class: "answer-text", text: q.answer }),
          h("p", { class: "funfact", text: q.funFact }),
          isPicture ? null : h("p", { class: "answer-cat", text: q.category }),
          q.credit ? h("p", { class: "photo-credit", text: "Photo: " + q.credit }) : null
        )
      );
      body.appendChild(viewScoring());
    }

    return h(
      "section",
      { class: "stage" + (state.revealed ? " is-revealed" : "") + (isPicture && q.image ? " stage--photo" : "") },
      h("div", { class: "stage-letter" }, h("span", { class: "tile tile--hero", "aria-label": "Letter " + state.letter }, state.letter)),
      body,
      scoreStrip()
    );
  }

  function viewScoring() {
    var grid = h("div", { class: "pick-grid", role: "group", "aria-labelledby": "scoring-title" });
    state.players.forEach(function (p, i) {
      grid.appendChild(
        h(
          "button",
          {
            type: "button",
            class: "pick-btn",
            "data-player": p.id,
            "aria-pressed": state.selected === p.id ? "true" : "false",
            onclick: function () {
              select(p.id);
            }
          },
          i < 9 ? h("kbd", { class: "pick-key", "aria-hidden": "true", text: String(i + 1) }) : null,
          h("span", { class: "pick-name", text: displayName(p) }),
          h("span", { class: "pick-score", text: String(p.score) })
        )
      );
    });
    grid.appendChild(
      h(
        "button",
        {
          type: "button",
          class: "pick-btn pick-btn--nobody",
          "data-player": NOBODY,
          "aria-pressed": state.selected === NOBODY ? "true" : "false",
          onclick: function () {
            select(NOBODY);
          }
        },
        h("kbd", { class: "pick-key", "aria-hidden": "true", text: "0" }),
        h("span", { class: "pick-name", text: "Nobody got it" })
      )
    );

    var who = state.players.filter(function (p) {
      return p.id === state.selected;
    })[0];
    var label = state.selected === NOBODY ? "Confirm: no point" : who ? "Confirm: point to " + displayName(who) : "Confirm";
    return h(
      "div",
      { class: "scoring" },
      h("h2", { class: "scoring-title", id: "scoring-title", text: "Who got it first?" }),
      grid,
      h("button", {
        type: "button",
        class: "btn btn--primary btn--xl",
        id: "btn-confirm",
        disabled: !state.selected,
        text: label,
        onclick: confirmScore
      })
    );
  }

  function scoreStrip() {
    return h(
      "ul",
      { class: "scorestrip", "aria-label": "Scores" },
      state.players.map(function (p) {
        return h(
          "li",
          { class: "strip-chip" + (state.lastAward === p.id && state.screen === "countdown" ? " is-bumped" : "") },
          h("span", { class: "strip-name", text: displayName(p) }),
          h("span", { class: "strip-score", text: String(p.score) })
        );
      })
    );
  }

  function reveal() {
    state.revealed = true;
    state.selected = null;
    render(".pick-btn");
  }

  function select(id) {
    state.selected = id;
    render("#btn-confirm");
  }

  function confirmScore() {
    if (!state.selected) return;
    var p = state.players.filter(function (o) {
      return o.id === state.selected;
    })[0];
    if (p) p.score += 1;
    state.lastAward = p ? p.id : NOBODY;
    if (state.index >= state.questions.length - 1) {
      state.screen = "final";
      render("#btn-again");
      celebrate();
    } else {
      state.screen = "countdown";
      countdown.elapsed = 0;
      countdown.paused = false;
      countdown.autoPaused = false;
      render("#btn-next");
    }
  }

  // ----- countdown -----

  function viewCountdown() {
    var q = state.questions[state.index];
    var who = state.players.filter(function (p) {
      return p.id === state.lastAward;
    })[0];
    var remaining = Math.max(0, COUNTDOWN_MS - countdown.elapsed);
    return h(
      "section",
      { class: "countdown" + (countdown.paused ? " is-paused" : "") },
      h(
        "div",
        { class: "count-head" },
        h("span", { class: "tile tile--big", "aria-label": "Letter " + state.letter }, state.letter),
        h(
          "p",
          { class: "count-result" },
          who ? displayName(who) + " gets the point for " : "Nobody got ",
          h("strong", { text: q.answer })
        )
      ),
      h("p", { class: "count-label", id: "count-label", text: countdown.paused ? "Paused" : "Next question in" }),
      h("p", { class: "count-num", id: "count-num", "aria-live": "off", text: String(Math.ceil(remaining / 1000)) }),
      h(
        "div",
        { class: "bar", role: "progressbar", "aria-label": "Time until the next question", "aria-valuemin": "0", "aria-valuemax": "5" },
        h("div", { class: "bar-fill", id: "bar-fill", style: "transform: scaleX(" + remaining / COUNTDOWN_MS + ")" })
      ),
      h(
        "div",
        { class: "count-actions" },
        h("button", {
          type: "button",
          class: "btn btn--pause",
          id: "btn-pause",
          text: countdown.paused ? "Resume" : "Pause",
          onclick: togglePause
        }),
        h("button", { type: "button", class: "btn btn--primary btn--xl", id: "btn-next", text: "Next question now", onclick: nextQuestion })
      ),
      h("h2", { class: "board-title", text: "Scoreboard" }),
      rankedList()
    );
  }

  function rankedList() {
    var ranked = Logic.rankPlayers(state.players);
    return h(
      "ol",
      { class: "scorelist" },
      ranked.map(function (r) {
        var p = state.players.filter(function (o) {
          return o.id === r.id;
        })[0];
        return h(
          "li",
          { class: "score-row" + (state.lastAward === r.id && state.screen === "countdown" ? " is-bumped" : "") + (r.rank === 1 ? " is-top" : "") },
          h("span", { class: "score-rank", text: String(r.rank) }),
          h("span", { class: "score-name", text: displayName(p) }),
          h("span", { class: "score-pts", text: plural(r.score, "point") })
        );
      })
    );
  }

  function startCountdownLoop() {
    countdown.startedAt = performance.now() - countdown.elapsed;
    var num = document.getElementById("count-num");
    var fill = document.getElementById("bar-fill");
    function frame(now) {
      if (!countdown.paused) countdown.elapsed = now - countdown.startedAt;
      var remaining = Math.max(0, COUNTDOWN_MS - countdown.elapsed);
      if (num) num.textContent = String(Math.max(1, Math.ceil(remaining / 1000)));
      if (fill) fill.style.transform = "scaleX(" + remaining / COUNTDOWN_MS + ")";
      if (remaining <= 0) {
        countdown.raf = 0;
        nextQuestion();
        return;
      }
      countdown.raf = requestAnimationFrame(frame);
    }
    countdown.raf = requestAnimationFrame(frame);
  }

  function stopCountdownLoop() {
    if (countdown.raf) cancelAnimationFrame(countdown.raf);
    countdown.raf = 0;
  }

  function setPaused(paused) {
    if (paused === countdown.paused) return;
    countdown.paused = paused;
    if (!paused) countdown.startedAt = performance.now() - countdown.elapsed;
    var btn = document.getElementById("btn-pause");
    var label = document.getElementById("count-label");
    var section = screenEl.querySelector(".countdown");
    if (btn) btn.textContent = paused ? "Resume" : "Pause";
    if (label) label.textContent = paused ? "Paused" : "Next question in";
    if (section) section.classList.toggle("is-paused", paused);
  }

  function togglePause() {
    countdown.autoPaused = false;
    setPaused(!countdown.paused);
  }

  function nextQuestion() {
    stopCountdownLoop();
    state.index += 1;
    state.revealed = false;
    state.selected = null;
    state.screen = "question";
    render("#btn-reveal");
  }

  // ----- final -----

  function viewFinal() {
    var top = Logic.winners(state.players);
    var headline, sub;
    var topScore = top.length ? top[0].score : 0;
    if (top.length === 1) {
      headline = displayName(top[0]) + " wins!";
      sub = "With " + plural(topScore, "point") + " out of " + state.questions.length + ".";
    } else if (topScore === 0) {
      headline = "It's a tie";
      sub = "Nobody scored, so " + listNames(top.map(displayName)) + " share first place.";
    } else {
      headline = "It's a tie!";
      sub = listNames(top.map(displayName)) + " share first place with " + plural(topScore, "point") + " each.";
    }
    return h(
      "section",
      { class: "final" },
      h("div", { class: "final-banner" }, h("span", { class: "tile tile--big" }, state.letter), h("div", null, h("h1", { class: "final-title", text: headline }), h("p", { class: "final-sub", text: sub }))),
      rankedList(),
      h(
        "div",
        { class: "final-actions" },
        h("button", { type: "button", class: "btn btn--primary btn--xl", id: "btn-again", text: "Play again on " + state.letter, onclick: startGame }),
        h("button", {
          type: "button",
          class: "btn",
          id: "btn-change-letter",
          text: "Change letter",
          onclick: function () {
            goToSetup('.letter-btn[aria-pressed="true"]', "letters");
          }
        }),
        h("button", {
          type: "button",
          class: "btn",
          id: "btn-change-players",
          text: "Change players",
          onclick: function () {
            goToSetup("#new-player");
          }
        })
      )
    );
  }

  function celebrate() {
    if (reduceMotion) return;
    var layer = h("div", { class: "confetti", "aria-hidden": "true" });
    var colours = ["tile--teal", "tile--coral", "tile--sun", "tile--violet"];
    for (var i = 0; i < 36; i++) {
      var t = h("span", { class: "confetti-tile " + colours[i % colours.length] }, state.letter);
      t.style.left = Math.random() * 100 + "vw";
      t.style.animationDelay = Math.random() * 0.8 + "s";
      t.style.animationDuration = 2.2 + Math.random() * 1.6 + "s";
      t.style.setProperty("--spin", Math.round(Math.random() * 720 - 360) + "deg");
      layer.appendChild(t);
    }
    document.body.appendChild(layer);
    setTimeout(function () {
      layer.remove();
    }, 4800);
  }

  // ---------- game flow ----------

  function startGame() {
    if (!state.players.length) return;
    state.players.forEach(function (p) {
      p.score = 0;
    });
    state.questions = Logic.pickQuestions(BANK, PICTURES, {
      letter: state.letter,
      length: state.length,
      includePictures: state.pictures,
      usage: state.usage
    });
    // Start loading this game's photos now, so each is ready when its round comes.
    state.questions.forEach(function (q) {
      if (q.image) new Image().src = q.image;
    });
    state.index = 0;
    state.revealed = false;
    state.selected = null;
    state.lastAward = undefined;
    state.editingId = null;
    state.setupMessage = "";
    state.screen = "question";
    save();
    closePanels();
    render("#btn-reveal");
  }

  function goToSetup(focus, scrollId) {
    stopCountdownLoop();
    state.screen = "setup";
    state.players.forEach(function (p) {
      p.score = 0;
    });
    closePanels();
    render(focus);
    if (scrollId) {
      var el = document.getElementById(scrollId);
      if (el) el.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
    }
  }

  // ---------- panels ----------

  function openPanel(panel) {
    panel.hidden = false;
    if (state.screen === "countdown" && !countdown.paused) {
      countdown.autoPaused = true;
      setPaused(true);
    }
    var first = panel.querySelector(".btn--primary");
    if (first) first.focus();
  }

  function closePanels() {
    var wasOpen = !scoresPanel.hidden || !confirmPanel.hidden;
    scoresPanel.hidden = true;
    confirmPanel.hidden = true;
    document.getElementById("btn-scores").setAttribute("aria-expanded", "false");
    if (wasOpen && state.screen === "countdown" && countdown.autoPaused) {
      countdown.autoPaused = false;
      setPaused(false);
    }
  }

  // Full screen, for a TV or projector. Browsers allow it only from a tap,
  // and some frames refuse it, so the button hides where it can't work.
  var fullBtn = document.getElementById("btn-full");
  var root = document.documentElement;
  var canFull = !!(root.requestFullscreen && document.fullscreenEnabled !== false);
  fullBtn.hidden = !canFull;
  function syncFull() {
    var on = !!document.fullscreenElement;
    fullBtn.textContent = on ? "Exit full screen" : "Full screen";
    fullBtn.setAttribute("aria-pressed", on ? "true" : "false");
  }
  fullBtn.addEventListener("click", function () {
    var p = document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen({ navigationUI: "hide" });
    if (p && p.catch)
      p.catch(function () {
        fullBtn.hidden = true;
      });
  });
  document.addEventListener("fullscreenchange", syncFull);

  document.getElementById("btn-scores").addEventListener("click", function () {
    var list = document.getElementById("scores-list");
    list.innerHTML = "";
    Logic.rankPlayers(state.players).forEach(function (r) {
      var p = state.players.filter(function (o) {
        return o.id === r.id;
      })[0];
      list.appendChild(
        h(
          "li",
          { class: "score-row" + (r.rank === 1 ? " is-top" : "") },
          h("span", { class: "score-rank", text: String(r.rank) }),
          h("span", { class: "score-name", text: displayName(p) }),
          h("span", { class: "score-pts", text: plural(r.score, "point") })
        )
      );
    });
    this.setAttribute("aria-expanded", "true");
    openPanel(scoresPanel);
  });
  document.getElementById("btn-scores-close").addEventListener("click", closePanels);

  document.getElementById("btn-quit").addEventListener("click", function () {
    if (state.screen === "final") return goToSetup("#btn-start");
    openPanel(confirmPanel);
  });
  document.getElementById("btn-keep").addEventListener("click", closePanels);
  document.getElementById("btn-restart").addEventListener("click", startGame);
  document.getElementById("btn-quit-confirm").addEventListener("click", function () {
    goToSetup("#btn-start");
  });
  [scoresPanel, confirmPanel].forEach(function (panel) {
    panel.addEventListener("click", function (e) {
      if (e.target === panel) closePanels();
    });
  });

  // ---------- keyboard shortcuts ----------
  // Enter/Space: main action. 1-9: pick a player. 0: nobody. P: pause.

  document.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var panelOpen = !scoresPanel.hidden || !confirmPanel.hidden;
    if (panelOpen) {
      if (e.key === "Escape") closePanels();
      return;
    }
    var t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    var onControl = t && t.closest && t.closest("button, a, label");
    var isAction = e.key === "Enter" || e.key === " ";

    if (state.screen === "question") {
      if (isAction && !onControl) {
        e.preventDefault();
        if (!state.revealed) reveal();
        else confirmScore();
      } else if (state.revealed && /^[0-9]$/.test(e.key)) {
        var n = Number(e.key);
        if (n === 0) select(NOBODY);
        else if (state.players[n - 1]) select(state.players[n - 1].id);
      }
    } else if (state.screen === "countdown") {
      if ((e.key === "p" || e.key === "P") || (e.key === " " && !onControl)) {
        e.preventDefault();
        togglePause();
      } else if (e.key === "Enter" && !onControl) {
        e.preventDefault();
        nextQuestion();
      }
    } else if (state.screen === "final" && isAction && !onControl) {
      e.preventDefault();
      startGame();
    }
  });

  // ---------- go ----------

  render();

  // Small hook for automated play-through tests.
  window.LT_App = {
    state: state,
    countdown: countdown
  };
})();
