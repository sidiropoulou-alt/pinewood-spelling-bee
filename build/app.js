(function () {
  "use strict";

  const WORDS = __WORDS_JSON__;
  const AUDIO = __AUDIO_JSON__;

  // Accepted American/British spellings for words that appear on the lists.
  const VARIANTS = {
    neighbor: ["neighbour"],
    flavor: ["flavour"],
    behavior: ["behaviour"],
    analyze: ["analyse"],
    criticize: ["criticise"],
    emphasize: ["emphasise"],
    scrutinize: ["scrutinise"]
  };

  const STORE_KEY = "pinewood-bee-2027-mastered";
  const LIST_LABELS = { core: "Core words", challenge: "Challenge words", impossible: "Tie-breakers" };
  const PAGE_SIZE = 48;

  const $ = (id) => document.getElementById(id);
  const els = {
    gradeCards: $("grade-cards"),
    deskGrade: $("desk-grade"),
    deskSet: $("desk-set"),
    deskSub: $("desk-sub"),
    counter: $("word-counter"),
    masteredLabel: $("mastered-label"),
    progressbar: $("progressbar"),
    progressFill: $("progress-fill"),
    practiceCard: $("practice-card"),
    complete: $("complete"),
    completeTitle: $("complete-title"),
    completeText: $("complete-text"),
    speakBtn: $("speak-btn"),
    hintDef: $("hint-def"),
    hintSentence: $("hint-sentence"),
    hintPos: $("hint-pos"),
    hintReveal: $("hint-reveal"),
    hintSlow: $("hint-slow"),
    hintBox: $("hint-box"),
    answer: $("answer"),
    checkBtn: $("check-btn"),
    feedback: $("feedback"),
    statCorrect: $("stat-correct"),
    statTried: $("stat-tried"),
    statStreak: $("stat-streak"),
    masteryNote: $("mastery-note"),
    shuffleBtn: $("shuffle-btn"),
    randomBtn: $("random-btn"),
    resetBtn: $("reset-btn"),
    skipBtn: $("skip-btn"),
    againBtn: $("again-btn"),
    nextListBtn: $("next-list-btn"),
    listGrade: $("list-grade"),
    listSet: $("list-set"),
    listSearch: $("list-search"),
    listCount: $("list-count"),
    wordGrid: $("word-grid"),
    moreRow: $("more-row"),
    moreBtn: $("more-btn"),
    emptyState: $("empty-state"),
    tabs: Array.from(document.querySelectorAll(".set-tab"))
  };

  const state = {
    grade: "1",
    set: "core",
    queue: [],
    idx: 0,
    answered: false,
    revealed: false,
    current: null,
    session: { correct: 0, tried: 0, streak: 0 },
    listLimit: PAGE_SIZE
  };

  const store = loadStore();
  const synth = window.speechSynthesis;

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return { mastered: {} };
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed.mastered === "object" ? parsed : { mastered: {} };
    } catch (err) {
      return { mastered: {} };
    }
  }
  function persist() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (err) { /* private mode */ }
  }

  function keyOf(grade, set) { return grade + "|" + set; }
  function wordsFor(grade, set) {
    return (WORDS[grade] && WORDS[grade][set]) ? WORDS[grade][set] : [];
  }
  function gradeLabel(grade) { return grade === "all" ? "All grades" : "Grade " + grade; }

  function masteredSet(grade, set) {
    const k = keyOf(grade, set);
    if (!store.mastered[k]) store.mastered[k] = {};
    return store.mastered[k];
  }
  function isMastered(grade, set, word) {
    const k = keyOf(grade, set);
    return !!(store.mastered[k] && store.mastered[k][word]);
  }
  function markMastered(grade, set, word) {
    masteredSet(grade, set)[word] = 1;
    persist();
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  /* ---------- speech ----------
     Each list ships as one recorded sprite (audio/gN-set.mp3) with a start time
     per word in AUDIO: the shared page runs in a frame that blocks the browser
     speech engine, so recordings come first and speech synthesis is a backup. */
  const AUDIO_BASE = "audio/";
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  const buffers = {};
  let ctx = null;
  let activeSource = null;
  let silentMode = false;

  function clipContext() {
    if (!AudioCtor) return null;
    if (!ctx) ctx = new AudioCtor();
    return ctx;
  }

  // One fetch per list; the decoded buffer is kept for every word on it.
  function bufferFor(chunk) {
    if (!buffers[chunk]) {
      buffers[chunk] = fetch(AUDIO_BASE + chunk + ".mp3")
        .then((res) => {
          if (!res.ok) throw new Error("audio " + res.status);
          return res.arrayBuffer();
        })
        .then((data) => new Promise((resolve, reject) => {
          clipContext().decodeAudioData(data, resolve, reject);
        }));
    }
    return buffers[chunk];
  }

  function enterSilentMode() {
    if (silentMode) return;
    silentMode = true;
    document.body.classList.add("no-speech");
    [els.speakBtn, els.hintSlow].forEach((b) => { if (b) b.disabled = true; });
    const label = document.querySelector(".prompt-label");
    if (label) label.textContent = "Read the clue, then spell it below";
    if (state.current) showSilentClues(state.current);
  }

  function speechSay(text, rate) {
    if (!(synth && window.SpeechSynthesisUtterance)) { enterSilentMode(); return; }
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = rate;
    u.pitch = 1;
    u.lang = "en-US";
    synth.speak(u);
  }

  function stopAudio() {
    if (!activeSource) return;
    try { activeSource.stop(); } catch (err) { /* already stopped */ }
    activeSource = null;
  }

  function playClip(word, slow) {
    const clip = AUDIO[word];
    const c = clipContext();
    if (!clip || !c) return false;
    if (c.state === "suspended") c.resume();
    const speechRate = slow ? 0.6 : 0.9;
    bufferFor(clip[0]).then((buf) => {
      stopAudio();
      const src = c.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = slow ? 0.62 : 0.95;
      src.connect(c.destination);
      src.onended = () => { if (activeSource === src) activeSource = null; };
      activeSource = src;
      src.start(0, clip[1], Math.max(0.1, clip[2] - 0.02));
    }, () => speechSay(word, speechRate));
    return true;
  }

  function speak(text, rate) {
    if (!playClip(text, !!rate && rate < 0.7)) speechSay(text, rate < 0.7 ? 0.6 : 0.9);
  }

  function preloadNext(word) {
    const clip = word && AUDIO[word];
    if (clip && clipContext()) bufferFor(clip[0]).catch(() => {});
  }

  /* ---------- grade cards ---------- */
  function updateGradeCards() {
    Array.from(els.gradeCards.querySelectorAll(".grade-card")).forEach((card) => {
      const grade = card.dataset.grade;
      card.setAttribute("aria-pressed", grade === state.grade ? "true" : "false");
      if (grade === "all") return;
      const core = wordsFor(grade, "core");
      const challenge = wordsFor(grade, "challenge");
      const total = core.length + challenge.length;
      let done = 0;
      core.forEach((w) => { if (isMastered(grade, "core", w.word)) done++; });
      challenge.forEach((w) => { if (isMastered(grade, "challenge", w.word)) done++; });
      const meta = card.querySelector(".grade-meta");
      const fill = card.querySelector(".progress-fill");
      if (meta) meta.textContent = done + " / " + total + " mastered";
      if (fill) fill.style.width = (total ? Math.round((done / total) * 100) : 0) + "%";
    });
  }

  function buildGradeCards() {
    const frag = document.createDocumentFragment();
    ["1", "2", "3", "4", "5", "6"].forEach((g) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "grade-card";
      btn.dataset.grade = g;
      btn.setAttribute("aria-pressed", "false");
      btn.innerHTML =
        '<span class="grade-num">' + g + "<span>grade</span></span>" +
        '<span class="grade-name">' + wordsFor(g, "core").length + " core · " + wordsFor(g, "challenge").length + " challenge</span>" +
        '<span class="grade-meta">0 / 110 mastered</span>' +
        '<span class="progress-track" aria-hidden="true"><span class="progress-fill"></span></span>';
      frag.appendChild(btn);
    });
    const tie = document.createElement("button");
    tie.type = "button";
    tie.className = "grade-card grade-card--all";
    tie.dataset.grade = "all";
    tie.setAttribute("aria-pressed", "false");
    tie.innerHTML =
      '<span class="grade-num">' + wordsFor("all", "impossible").length + "<span>words</span></span>" +
      '<span class="grade-name">Tie-breakers · all grades</span>' +
      '<span class="grade-meta">The “impossible” list</span>';
    frag.appendChild(tie);
    els.gradeCards.appendChild(frag);
    els.gradeCards.addEventListener("click", (e) => {
      const card = e.target.closest(".grade-card");
      if (!card) return;
      state.grade = card.dataset.grade;
      state.set = state.grade === "all" ? "impossible" : "core";
      loadQueue(true);
      document.getElementById("practice").scrollIntoView({ behavior: "smooth", block: "start" });
      window.setTimeout(() => els.answer.focus({ preventScroll: true }), 450);
    });
  }

  /* ---------- practice ---------- */
  function loadQueue(reshuffle) {
    const list = wordsFor(state.grade, state.set);
    state.queue = reshuffle ? shuffle(list) : list.slice();
    state.idx = 0;
    state.session = { correct: 0, tried: 0, streak: 0 };
    updateTabs();
    updateGradeCards();
    updateSessionUI();
    renderCard();
  }

  function updateTabs() {
    els.tabs.forEach((tab) => {
      tab.setAttribute("aria-selected", tab.dataset.set === state.set ? "true" : "false");
    });
    els.deskGrade.textContent = gradeLabel(state.grade);
    els.deskSet.textContent = LIST_LABELS[state.set] || "";
    const total = wordsFor(state.grade, state.set).length;
    els.deskSub.textContent = total + (total === 1 ? " word on this list" : " words on this list");
  }

  function clearFeedback() {
    els.feedback.className = "feedback";
    els.feedback.innerHTML = "";
    els.answer.readOnly = false;
    els.answer.value = "";
    els.answer.classList.remove("shake");
  }

  function hideHints() {
    els.hintBox.classList.remove("is-open");
    els.hintBox.innerHTML = "";
    els.hintBox.removeAttribute("data-kind");
    [els.hintDef, els.hintSentence].forEach((b) => b.setAttribute("aria-expanded", "false"));
    [els.hintPos, els.hintReveal, els.hintSlow].forEach((b) => b.classList.remove("is-on"));
  }

  // No speech engine: keep the desk usable by showing the clue straight away.
  function showSilentClues(w) {
    hideHints();
    els.hintBox.dataset.kind = "def";
    els.hintBox.innerHTML =
      '<span class="hint-k">Definition · ' + escapeHtml(w.pos) + "</span>" + escapeHtml(w.def) +
      '<div style="height:.55rem"></div><span class="hint-k">In a sentence</span><em>' + escapeHtml(w.sentence) + "</em>";
    els.hintBox.classList.add("is-open");
    els.hintDef.setAttribute("aria-expanded", "true");
    els.hintSentence.setAttribute("aria-expanded", "true");
  }

  function renderCard() {
    state.revealed = false;
    clearFeedback();
    hideHints();
    els.practiceCard.hidden = false;
    els.complete.classList.remove("is-on");

    if (!state.queue.length || state.idx >= state.queue.length) {
      showComplete();
      return;
    }

    state.current = state.queue[state.idx];
    state.answered = false;

    els.counter.textContent = "Word " + (state.idx + 1) + " of " + state.queue.length;
    updateProgress();
    els.answer.value = "";
    els.answer.readOnly = false;
    preloadNext(state.queue[state.idx + 1] && state.queue[state.idx + 1].word);
    els.checkBtn.disabled = false;
    updateSessionUI();
  }

  function updateProgress() {
    const total = state.queue.length;
    const done = Object.keys(masteredSet(state.grade, state.set)).filter((word) =>
      state.queue.some((w) => w.word === word)
    ).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    els.progressFill.style.width = pct + "%";
    els.progressbar.setAttribute("aria-valuemax", String(total));
    els.progressbar.setAttribute("aria-valuenow", String(done));
    els.masteredLabel.textContent = done + " of " + total + " mastered";
    els.masteryNote.textContent = done === 0
      ? "Nothing yet — hear a word and spell it correctly to mark it mastered."
      : done === total
        ? "Every word on this list is mastered. Impressive!"
        : done + " of " + total + " words on this list are mastered. Keep going.";
  }

  function updateSessionUI() {
    els.statCorrect.textContent = state.session.correct;
    els.statTried.textContent = state.session.tried;
    els.statStreak.textContent = state.session.streak;
  }

  function showHint(kind) {
    const w = state.current;
    if (!w) return;
    const isOpen = els.hintBox.classList.contains("is-open") && els.hintBox.dataset.kind === kind;
    if (isOpen) { hideHints(); return; }
    hideHints();
    els.hintBox.dataset.kind = kind;
    if (kind === "def") {
      els.hintBox.innerHTML = '<span class="hint-k">Definition · ' + escapeHtml(w.pos) + "</span>" + escapeHtml(w.def);
      els.hintDef.setAttribute("aria-expanded", "true");
    } else if (kind === "sentence") {
      els.hintBox.innerHTML = '<span class="hint-k">In a sentence</span><em>' + escapeHtml(w.sentence) + "</em>";
      els.hintSentence.setAttribute("aria-expanded", "true");
    } else if (kind === "pos") {
      els.hintBox.innerHTML = '<span class="hint-k">Part of speech</span>' + escapeHtml(w.pos);
      els.hintPos.classList.add("is-on");
    } else if (kind === "reveal") {
      els.hintBox.innerHTML = '<span class="hint-k">The word is</span><em style="font-size:1.15rem;letter-spacing:.06em">' +
        escapeHtml(w.word.split("").join(" ")) + "</em>";
      els.hintReveal.classList.add("is-on");
      state.revealed = true;
    }
    els.hintBox.classList.add("is-open");
  }

  function normalize(s) {
    return s.toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, " ").trim();
  }

  function accepted(word, guess) {
    const w = normalize(word);
    const g = normalize(guess);
    if (g === w) return true;
    if (VARIANTS[w] && VARIANTS[w].indexOf(g) !== -1) return true;
    for (const base in VARIANTS) {
      if (VARIANTS[base].indexOf(w) !== -1 && g === base) return true;
    }
    return false;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function diffLetters(target, guess) {
    const a = target.toLowerCase().split("");
    const b = guess.toLowerCase().split("");
    const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const keepA = new Array(a.length).fill(false);
    const keepB = new Array(b.length).fill(false);
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { keepA[i] = true; keepB[j] = true; i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
      else j++;
    }
    return {
      target: target.split("").map((ch, k) => ({ ch: ch, ok: keepA[k] })),
      guess: guess.split("").map((ch, k) => ({ ch: ch, ok: keepB[k] }))
    };
  }

  function letterRow(label, letters, cls) {
    const spans = letters.map((l) => '<span class="letter ' + (l.ok ? "" : cls) + '">' + escapeHtml(l.ch) + "</span>").join("");
    return '<div class="diff-row"><span class="diff-k">' + label + '</span><span class="letters">' + spans + "</span></div>";
  }

  function checkAnswer() {
    if (!state.current || state.answered) return;
    const guess = els.answer.value;
    if (!normalize(guess)) {
      els.answer.classList.remove("shake");
      void els.answer.offsetWidth;
      els.answer.classList.add("shake");
      els.answer.focus();
      return;
    }
    const w = state.current;
    const right = accepted(w.word, guess);
    state.answered = true;
    state.session.tried++;
    els.answer.readOnly = true;
    els.checkBtn.disabled = true;

    if (right) {
      state.session.correct++;
      state.session.streak++;
      const counted = !state.revealed;
      if (counted) markMastered(state.grade, state.set, w.word);
      els.feedback.className = "feedback good is-on";
      els.feedback.innerHTML =
        '<div class="feedback-head">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.4 10.8 15 16 9.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
          "Correct — " + escapeHtml(w.word) +
        "</div>" +
        "<p>" + escapeHtml(w.pos) + " · " + escapeHtml(w.def) + "</p>" +
        (counted ? "" : "<p><strong>Nice spelling.</strong> You used “Show word”, so this one isn’t marked as mastered yet.</p>") +
        '<div class="next-row"><button class="btn btn--dark btn--sm" type="button" data-next>Next word · Enter</button></div>';
    } else {
      state.session.streak = 0;
      const d = diffLetters(w.word, guess);
      els.feedback.className = "feedback bad is-on";
      els.feedback.innerHTML =
        '<div class="feedback-head">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.1" stroke-linecap="round"/></svg>' +
          "Not quite — the word is " + escapeHtml(w.word) +
        "</div>" +
        '<div class="diff">' + letterRow("Correct", d.target, "missing") + letterRow("You wrote", d.guess, "extra") + "</div>" +
        "<p>" + escapeHtml(w.pos) + " · " + escapeHtml(w.def) + "</p>" +
        '<div class="next-row">' +
          '<button class="btn btn--dark btn--sm" type="button" data-next>Next word · Enter</button>' +
          '<button class="btn btn--sm" type="button" data-retry>Try it again</button>' +
        "</div>";
    }
    updateSessionUI();
    updateProgress();
    updateGradeCards();
    markCardsMastered();
  }

  function retryWord() {
    state.answered = false;
    state.session.tried--;
    clearFeedback();
    els.checkBtn.disabled = false;
    els.answer.focus();
    updateSessionUI();
  }

  function nextWord() {
    state.idx++;
    if (state.idx >= state.queue.length) {
      state.answered = true;
      showComplete();
      return;
    }
    renderCard();
    els.answer.focus({ preventScroll: true });
  }

  function showComplete() {
    els.practiceCard.hidden = true;
    els.complete.classList.add("is-on");
    const total = state.queue.length;
    els.completeTitle.textContent = "That’s the whole " + (LIST_LABELS[state.set] || "word").toLowerCase() + " list!";
    els.completeText.textContent =
      "You spelled " + state.session.correct + " of " + total + " correctly this round, with " +
      state.session.tried + " attempt" + (state.session.tried === 1 ? "" : "s") + " made. " +
      "Shuffle the list for another pass, or move on to the next round.";
    els.counter.textContent = "List complete";
    els.masteredLabel.textContent = Object.keys(masteredSet(state.grade, state.set)).length + " words mastered";
    els.nextListBtn.textContent = state.set === "core" ? "Try the challenge list"
      : state.set === "challenge" ? "Try the tie-breakers" : "Back to the core list";
    updateProgress();
    updateGradeCards();
  }

  /* ---------- word list explorer ---------- */
  function buildListControls() {
    const gradeSel = els.listGrade;
    const all = document.createElement("option");
    all.value = "all";
    all.textContent = "All grades";
    gradeSel.appendChild(all);
    ["1", "2", "3", "4", "5", "6"].forEach((g) => {
      const o = document.createElement("option");
      o.value = g;
      o.textContent = "Grade " + g;
      gradeSel.appendChild(o);
    });
    gradeSel.value = "all";
    [gradeSel, els.listSet].forEach((el) => el.addEventListener("change", () => {
      state.listLimit = PAGE_SIZE;
      renderList();
    }));
    let t;
    els.listSearch.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(() => { state.listLimit = PAGE_SIZE; renderList(); }, 120);
    });
    els.moreBtn.addEventListener("click", () => { state.listLimit += PAGE_SIZE; renderList(); });
    els.wordGrid.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-practise]");
      if (btn) { practiseWord(btn.dataset.grade, btn.dataset.set, btn.dataset.practise); return; }
      const hear = e.target.closest("[data-hear]");
      if (hear) speak(hear.dataset.hear, 0.85);
    });
  }

  function listEntries() {
    const grade = els.listGrade.value;
    const set = els.listSet.value;
    const q = normalize(els.listSearch.value);
    const rows = [];
    const match = (w) => !q || normalize(w.word + " " + w.def + " " + w.sentence).indexOf(q) !== -1;

    if (set === "all" || set === "impossible") {
      wordsFor("all", "impossible").forEach((w) => {
        if (match(w)) rows.push({ grade: "all", set: "impossible", w: w });
      });
    }
    if (set !== "impossible") {
      const grades = grade === "all" ? ["1", "2", "3", "4", "5", "6"] : [grade];
      grades.forEach((g) => {
        (set === "all" ? ["core", "challenge"] : [set]).forEach((s) => {
          wordsFor(g, s).forEach((w) => {
            if (match(w)) rows.push({ grade: g, set: s, w: w });
          });
        });
      });
    }
    return rows;
  }

  function renderList() {
    const rows = listEntries();
    els.listCount.textContent = rows.length + (rows.length === 1 ? " word" : " words");
    els.emptyState.hidden = rows.length > 0;
    els.moreRow.hidden = rows.length <= state.listLimit;
    const slice = rows.slice(0, state.listLimit);
    if (!slice.length) { els.wordGrid.innerHTML = ""; return; }

    els.wordGrid.innerHTML = slice.map((row) => {
      const w = row.w;
      const done = isMastered(row.grade, row.set, w.word);
      const tag = row.grade === "all" ? "Tie-breaker" : "Grade " + row.grade;
      return '<article class="word-card' + (done ? " is-mastered" : "") + '" data-word="' + escapeHtml(w.word) + '" data-grade="' + row.grade + '" data-set="' + row.set + '">' +
        '<header><h3>' + escapeHtml(w.word) + '</h3><span class="pos">' + escapeHtml(w.pos) + '</span><span class="pos">' + tag + "</span></header>" +
        '<p class="definition">' + escapeHtml(w.def) + "</p>" +
        '<p class="sentence">' + escapeHtml(w.sentence) + "</p>" +
        '<div class="card-actions">' +
          '<button class="btn btn--sm btn--primary" type="button" data-practise="' + escapeHtml(w.word) + '" data-grade="' + row.grade + '" data-set="' + row.set + '">Practise</button>' +
          '<button class="btn btn--sm" type="button" data-hear="' + escapeHtml(w.word) + '">Hear it</button>' +
        "</div>" +
      "</article>";
    }).join("");
  }

  function markCardsMastered() {
    Array.from(els.wordGrid.querySelectorAll(".word-card")).forEach((card) => {
      card.classList.toggle("is-mastered", isMastered(card.dataset.grade, card.dataset.set, card.dataset.word));
    });
  }

  function practiseWord(grade, set, word) {
    state.grade = grade;
    state.set = set;
    const list = wordsFor(grade, set);
    const chosen = list.find((w) => w.word === word);
    const rest = shuffle(list.filter((w) => w.word !== word));
    state.queue = chosen ? [chosen].concat(rest) : rest;
    state.idx = 0;
    state.session = { correct: 0, tried: 0, streak: 0 };
    updateTabs();
    updateGradeCards();
    updateSessionUI();
    renderCard();
    document.getElementById("practice").scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => els.answer.focus({ preventScroll: true }), 500);
  }

  /* ---------- events ---------- */
  els.speakBtn.addEventListener("click", () => { if (state.current) speak(state.current.word, 0.85); });
  els.hintSlow.addEventListener("click", () => {
    if (!state.current) return;
    els.hintSlow.classList.add("is-on");
    speak(state.current.word, 0.5);
    setTimeout(() => els.hintSlow.classList.remove("is-on"), 1600);
  });
  els.hintDef.addEventListener("click", () => showHint("def"));
  els.hintSentence.addEventListener("click", () => showHint("sentence"));
  els.hintPos.addEventListener("click", () => showHint("pos"));
  els.hintReveal.addEventListener("click", () => showHint("reveal"));

  els.checkBtn.addEventListener("click", checkAnswer);
  els.answer.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (state.answered) nextWord(); else checkAnswer();
  });
  els.answer.addEventListener("input", () => {
    if (!state.answered) els.answer.classList.remove("shake");
  });

  els.feedback.addEventListener("click", (e) => {
    if (e.target.closest("[data-next]")) nextWord();
    if (e.target.closest("[data-retry]")) retryWord();
  });

  els.tabs.forEach((tab) => tab.addEventListener("click", () => {
    state.set = tab.dataset.set;
    if (state.set === "impossible") state.grade = "all";
    else if (state.grade === "all") state.grade = "1";
    loadQueue(true);
    els.answer.focus({ preventScroll: true });
  }));

  els.shuffleBtn.addEventListener("click", () => { loadQueue(true); els.answer.focus({ preventScroll: true }); });
  els.randomBtn.addEventListener("click", () => {
    if (!state.queue.length) return;
    state.idx = Math.floor(Math.random() * state.queue.length);
    state.session = { correct: 0, tried: 0, streak: 0 };
    renderCard();
    els.answer.focus({ preventScroll: true });
  });
  els.skipBtn.addEventListener("click", () => {
    if (!state.current) return;
    if (!state.answered) state.session.tried++;
    state.session.streak = 0;
    state.answered = true;
    els.feedback.className = "feedback bad is-on";
    els.feedback.innerHTML =
      '<div class="feedback-head">The word is ' + escapeHtml(state.current.word) + "</div>" +
      "<p>" + escapeHtml(state.current.def) + "</p>" +
      '<div class="next-row"><button class="btn btn--dark btn--sm" type="button" data-next>Next word · Enter</button></div>';
    els.answer.readOnly = true;
    els.checkBtn.disabled = true;
    updateSessionUI();
  });
  els.resetBtn.addEventListener("click", () => {
    if (!window.confirm("Reset every mastered word on this device? This cannot be undone.")) return;
    store.mastered = {};
    persist();
    updateProgress();
    updateGradeCards();
    markCardsMastered();
  });

  els.againBtn.addEventListener("click", () => { loadQueue(true); });
  els.nextListBtn.addEventListener("click", () => {
    if (state.set === "core") state.set = "challenge";
    else if (state.set === "challenge") { state.set = "impossible"; state.grade = "all"; }
    else { state.set = "core"; state.grade = "1"; }
    loadQueue(true);
  });

  /* ---------- nav highlight ---------- */
  const navLinks = Array.from(document.querySelectorAll(".nav a"));
  const sections = navLinks.map((a) => document.querySelector(a.getAttribute("href"))).filter(Boolean);
  if ("IntersectionObserver" in window && sections.length) {
    const obs = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        navLinks.forEach((a) => a.removeAttribute("aria-current"));
        const link = navLinks.find((a) => a.getAttribute("href") === "#" + entry.target.id);
        if (link) link.setAttribute("aria-current", "true");
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    sections.forEach((s) => obs.observe(s));
  }

  /* ---------- init ---------- */
  buildGradeCards();
  buildListControls();
  renderList();
  loadQueue(true);
})();
