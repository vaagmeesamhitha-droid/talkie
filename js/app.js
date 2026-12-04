import {
  VOCABULARY,
  PHRASING_UPGRADES,
  MENTAL_MODELS,
  FRAMEWORKS,
  IMPROMPTU_DRILLS,
  CURRENT_AFFAIRS,
  VORACIOUS_SYLLABUS,
  FOLLOW_UP_PROMPTS,
  buildMasterPrompt
} from "./data.js";
import { analyzeRhetoric, checkSentenceUsage } from "./analyzer.js";

const STORAGE_KEY = "eloquence_studio_state_v1";

const DEFAULT_STATE = {
  theme: "light",
  streak: 1,
  lastActiveDate: null,
  ritualDate: null,
  ritual: { word: false, affairs: false, speak: false, read: false },
  masteredWords: [],
  practiceLogs: [],
  readingLogs: [],
  wotdIndex: 0,
  upgradeIndex: 0,
  modelIndex: 0,
  briefIndex: 0,
  selectedFramework: "prep",
  geminiKey: "",
  promptConfig: {
    focus: "balanced",
    time: "15 minutes",
    tone: "articulate, warm, and incisive",
    interests: "Technology, geopolitics, economics, philosophy, science, and culture"
  }
};

let state = loadState();
let currentDrill = IMPROMPTU_DRILLS[0];
let activeDomainFilter = "all";
let filteredVocab = [...VOCABULARY];
let flashcardIdx = 0;
let flashcardFlipped = false;

// Timer & speech state
let timerRemaining = 60;
let timerInterval = null;
let recognition = null;
let isListening = false;

function getTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      ritual: { ...DEFAULT_STATE.ritual, ...(parsed.ritual || {}) },
      promptConfig: { ...DEFAULT_STATE.promptConfig, ...(parsed.promptConfig || {}) }
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function syncDailyRollover() {
  const today = getTodayKey();
  if (state.ritualDate !== today) {
    // Check streak continuity
    if (state.lastActiveDate) {
      const prev = new Date(state.lastActiveDate + "T00:00:00");
      const curr = new Date(today + "T00:00:00");
      const diffDays = Math.round((curr - prev) / (1000 * 60 * 60 * 24));
      if (diffDays === 1) {
        state.streak += 1;
      } else if (diffDays > 1) {
        state.streak = 1;
      }
    }
    state.ritualDate = today;
    state.ritual = { word: false, affairs: false, speak: false, read: false };

    // Deterministic daily rotation by day-of-year
    const daySeed = Math.floor(Date.now() / 86400000);
    state.wotdIndex = daySeed % VOCABULARY.length;
    state.briefIndex = daySeed % CURRENT_AFFAIRS.length;
    state.upgradeIndex = daySeed % PHRASING_UPGRADES.length;
    state.modelIndex = daySeed % MENTAL_MODELS.length;
    saveState();
  }
}

function markActivity() {
  state.lastActiveDate = getTodayKey();
  saveState();
  renderHeaderStats();
}

// Theme
function applyTheme() {
  document.documentElement.setAttribute("data-theme", state.theme);
  const isDark = state.theme === "dark";
  document.getElementById("theme-icon").textContent = isDark ? "☀" : "☾";
  document.getElementById("theme-label").textContent = isDark ? "Light" : "Dark";
}

function renderHeaderStats() {
  document.getElementById("streak-count").textContent = state.streak;
  document.getElementById("mastered-count").textContent = state.masteredWords.length;
  document.getElementById("total-vocab-count").textContent = VOCABULARY.length;
}

// Tabs
function switchTab(tabName) {
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    const active = panel.id === `tab-${tabName}`;
    panel.classList.toggle("active", active);
    panel.hidden = !active;
  });
}

// Today's Briefing Tab
function renderTodayTab() {
  const formatted = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric"
  });
  document.getElementById("today-date").textContent = `DAILY INTELLECTUAL RITUAL · ${formatted.toUpperCase()}`;

  // Checklist
  const checkboxes = document.querySelectorAll("[data-ritual]");
  let doneCount = 0;
  checkboxes.forEach((cb) => {
    const key = cb.dataset.ritual;
    cb.checked = Boolean(state.ritual[key]);
    if (cb.checked) doneCount += 1;
  });
  const pct = (doneCount / 4) * 100;
  document.getElementById("ritual-progress-fill").style.width = `${pct}%`;
  document.getElementById("ritual-status").textContent = `${doneCount} of 4 completed today`;

  // Word of the day
  const w = VOCABULARY[state.wotdIndex % VOCABULARY.length];
  const isMastered = state.masteredWords.includes(w.word);
  document.getElementById("wotd-container").innerHTML = `
    <div class="word-head">
      <span class="word-title">${escapeHtml(w.word)}</span>
      <span class="word-meta">${escapeHtml(w.phonetic)} · ${escapeHtml(w.pos)}</span>
      <span class="badge">${escapeHtml(w.theme)}</span>
    </div>
    <p><strong>Definition:</strong> ${escapeHtml(w.definition)}</p>
    <p class="small muted"><strong>Usage nuance:</strong> ${escapeHtml(w.nuance)}</p>
    <div class="quote-box">“${escapeHtml(w.example)}”</div>
    <div class="btn-row">
      <button class="btn btn-secondary btn-xs" id="wotd-speak-btn" type="button">🔊 Pronounce</button>
      <button class="btn ${isMastered ? "btn-primary" : "btn-ghost"} btn-xs" id="wotd-master-btn" type="button">
        ${isMastered ? "✓ Mastered" : "Mark Mastered"}
      </button>
    </div>
  `;

  document.getElementById("wotd-speak-btn").addEventListener("click", () => speakText(w.word));
  document.getElementById("wotd-master-btn").addEventListener("click", () => toggleMastered(w.word));

  // Daily briefing
  const b = CURRENT_AFFAIRS[state.briefIndex % CURRENT_AFFAIRS.length];
  document.getElementById("daily-brief-container").innerHTML = `
    <span class="badge badge-warm">${escapeHtml(b.domain)}</span>
    <h3 class="mt-md">${escapeHtml(b.title)}</h3>
    <p>${escapeHtml(b.summary)}</p>
    <p class="small"><strong>Why it matters:</strong> ${escapeHtml(b.whyItMatters)}</p>
    <p class="small muted"><strong>Key Lexicon:</strong> ${b.lexicon.map(escapeHtml).join(" · ")}</p>
  `;

  // Phrasing upgrade
  const up = PHRASING_UPGRADES[state.upgradeIndex % PHRASING_UPGRADES.length];
  document.getElementById("upgrade-container").innerHTML = `
    <div class="upgrade-pair">
      <div class="upgrade-bad"><strong>Instead of:</strong> “${escapeHtml(up.weak)}”</div>
      <div class="upgrade-good"><strong>Try:</strong> “${escapeHtml(up.strong)}”</div>
      <p class="small muted"><strong>Why it works:</strong> ${escapeHtml(up.lesson)}</p>
    </div>
  `;

  // Mental model
  const mm = MENTAL_MODELS[state.modelIndex % MENTAL_MODELS.length];
  document.getElementById("model-container").innerHTML = `
    <h3>${escapeHtml(mm.name)}</h3>
    <p>${escapeHtml(mm.summary)}</p>
    <div class="quote-box"><strong>In practice:</strong> ${escapeHtml(mm.application)}</div>
  `;

  // Target word badge in Gym
  document.getElementById("target-word-badge").textContent = `Target word: ${w.word}`;
}

function speakText(text) {
  if (!("speechSynthesis" in window)) {
    showToast("Speech synthesis not supported in this browser.");
    return;
  }
  const utter = new SpeechSynthesisUtterance(text);
  utter.rate = 0.92;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utter);
}

// Communication Gym
function renderFrameworks() {
  const strip = document.getElementById("framework-strip");
  strip.innerHTML = FRAMEWORKS.map(
    (fw) => `
      <div class="framework-card ${fw.id === state.selectedFramework ? "active" : ""}" data-fw="${fw.id}">
        <h4>${escapeHtml(fw.name)}</h4>
        <div class="small"><strong>${escapeHtml(fw.tagline)}</strong></div>
        <p class="small muted" style="margin-top:0.3rem; margin-bottom:0;">${escapeHtml(fw.description)}</p>
      </div>
    `
  ).join("");

  strip.querySelectorAll(".framework-card").forEach((el) => {
    el.addEventListener("click", () => {
      state.selectedFramework = el.dataset.fw;
      saveState();
      renderFrameworks();
    });
  });
}

function pickDrill() {
  const cat = document.getElementById("prompt-category").value;
  const pool = cat === "all" ? IMPROMPTU_DRILLS : IMPROMPTU_DRILLS.filter((d) => d.category === cat);
  const candidates = pool.filter((d) => d.prompt !== currentDrill.prompt);
  const list = candidates.length ? candidates : pool;
  currentDrill = list[Math.floor(Math.random() * list.length)];
  renderDrill();
}

function renderDrill() {
  document.getElementById("drill-question").textContent = currentDrill.prompt;
  const fw = FRAMEWORKS.find((f) => f.id === state.selectedFramework) || FRAMEWORKS[0];
  document.getElementById("drill-meta").innerHTML = `
    <span class="badge">${escapeHtml(currentDrill.category)}</span>
    <span class="badge badge-warm">Suggested: ${escapeHtml(fw.name)}</span>
    <span class="small muted">${escapeHtml(currentDrill.hint)}</span>
  `;
}

function updateTimerDisplay() {
  const mins = String(Math.floor(timerRemaining / 60)).padStart(2, "0");
  const secs = String(timerRemaining % 60).padStart(2, "0");
  document.getElementById("timer-display").textContent = `${mins}:${secs}`;
}

function toggleTimer() {
  const btn = document.getElementById("timer-toggle");
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
    btn.textContent = "Resume Timer";
    return;
  }
  btn.textContent = "Pause";
  timerInterval = setInterval(() => {
    timerRemaining -= 1;
    updateTimerDisplay();
    if (timerRemaining <= 0) {
      clearInterval(timerInterval);
      timerInterval = null;
      btn.textContent = "Start Timer";
      showToast("Time! Review your clarity and conciseness.");
    }
  }, 1000);
}

function resetTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
  timerRemaining = Number(document.getElementById("timer-duration").value) || 60;
  document.getElementById("timer-toggle").textContent = "Start Timer";
  updateTimerDisplay();
}

function toggleMic() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const micBtn = document.getElementById("mic-btn");
  const statusEl = document.getElementById("mic-status");

  if (!SpeechRec) {
    statusEl.textContent = "SpeechRecognition is unavailable in this browser. Type your response directly.";
    showToast("Voice dictation requires Chrome or Edge.");
    return;
  }

  if (isListening && recognition) {
    recognition.stop();
    return;
  }

  recognition = new SpeechRec();
  recognition.lang = "en-US";
  recognition.continuous = true;
  recognition.interimResults = false;

  recognition.onstart = () => {
    isListening = true;
    micBtn.textContent = "⏹ Stop Dictation";
    statusEl.textContent = "Listening... speak clearly into your microphone.";
  };

  recognition.onresult = (event) => {
    const textarea = document.getElementById("gym-response");
    let appended = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (event.results[i].isFinal) {
        appended += event.results[i][0].transcript + " ";
      }
    }
    if (appended) {
      textarea.value = (textarea.value.trimEnd() + " " + appended).trimStart();
    }
  };

  recognition.onerror = (e) => {
    statusEl.textContent = `Mic note: ${e.error}. You can continue typing anytime.`;
  };

  recognition.onend = () => {
    isListening = false;
    micBtn.textContent = "🎙 Start Dictation";
    statusEl.textContent = "Dictation stopped. Click Analyze Rhetoric when ready.";
  };

  recognition.start();
}

function runGymAnalysis() {
  const text = document.getElementById("gym-response").value;
  const targetWord = VOCABULARY[state.wotdIndex % VOCABULARY.length].word;
  const res = analyzeRhetoric(text, targetWord, VOCABULARY);
  const out = document.getElementById("analysis-output");

  if (res.empty) {
    out.innerHTML = `<p class="muted">Enter or dictate a response first to run the rhetoric audit.</p>`;
    return;
  }

  out.innerHTML = `
    <div class="metric-grid">
      <div class="metric-box">
        <div class="metric-val">${res.wordCount} words</div>
        <div class="metric-lbl">~${res.estSeconds}s spoken pace</div>
      </div>
      <div class="metric-box">
        <div class="metric-val">${res.lexicalDiversity}%</div>
        <div class="metric-lbl">Lexical diversity</div>
      </div>
      <div class="metric-box">
        <div class="metric-val">${res.avgSentenceLen} words</div>
        <div class="metric-lbl">Avg sentence length</div>
      </div>
      <div class="metric-box">
        <div class="metric-val">${res.totalFillers}</div>
        <div class="metric-lbl">Filler / hedge words</div>
      </div>
    </div>
    ${
      res.usedLexiconWords.length
        ? `<p class="small"><strong>Curated lexicon used:</strong> <span class="badge badge-success">${res.usedLexiconWords.map(escapeHtml).join(", ")}</span></p>`
        : ""
    }
    <ul class="feedback-list">
      ${res.suggestions.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}
    </ul>
  `;
}

function savePracticeEntry() {
  const text = document.getElementById("gym-response").value.trim();
  if (!text) {
    showToast("Write or dictate a response before saving.");
    return;
  }
  const targetWord = VOCABULARY[state.wotdIndex % VOCABULARY.length].word;
  const res = analyzeRhetoric(text, targetWord, VOCABULARY);
  state.practiceLogs.unshift({
    date: new Date().toLocaleString(),
    prompt: currentDrill.prompt,
    wordCount: res.wordCount,
    fillers: res.totalFillers,
    text
  });
  state.practiceLogs = state.practiceLogs.slice(0, 20);
  state.ritual.speak = true;
  markActivity();
  renderTodayTab();
  renderPracticeLogs();
  showToast("Practice entry saved!");
}

function renderPracticeLogs() {
  const box = document.getElementById("practice-logs");
  if (!state.practiceLogs.length) {
    box.innerHTML = `<p class="small muted">No practice entries saved yet.</p>`;
    return;
  }
  box.innerHTML = state.practiceLogs
    .map(
      (log) => `
      <div class="log-item">
        <div class="log-item-head">
          <span>${escapeHtml(log.date)}</span>
          <span>${log.wordCount} words · ${log.fillers} fillers</span>
        </div>
        <p class="small"><strong>${escapeHtml(log.prompt)}</strong></p>
        <p class="small muted" style="margin-bottom:0;">${escapeHtml(log.text.slice(0, 220))}${log.text.length > 220 ? "…" : ""}</p>
      </div>
    `
    )
    .join("");
}

// Current Affairs
function renderAffairs() {
  const items =
    activeDomainFilter === "all"
      ? CURRENT_AFFAIRS
      : CURRENT_AFFAIRS.filter((a) => a.domain === activeDomainFilter);

  document.getElementById("affairs-grid").innerHTML = items
    .map(
      (a) => `
      <article class="card affair-card">
        <div class="card-header" style="margin-bottom:0.25rem;">
          <span class="badge badge-warm">${escapeHtml(a.domain)}</span>
          <span class="small muted">${escapeHtml(a.readTime)}</span>
        </div>
        <h3>${escapeHtml(a.title)}</h3>
        <p class="small">${escapeHtml(a.summary)}</p>
        <div class="affair-section-label">Why It Matters</div>
        <p class="small">${escapeHtml(a.whyItMatters)}</p>
        <div class="affair-section-label">Smart Talking Points</div>
        <ul class="affair-points">
          ${a.talkingPoints.map((tp) => `<li>${escapeHtml(tp)}</li>`).join("")}
        </ul>
        <div class="affair-section-label">Steelman Counterpoint</div>
        <p class="small muted">${escapeHtml(a.steelman)}</p>
        <div class="btn-row mt-md">
          <button class="btn btn-secondary btn-xs practice-affair-btn" data-title="${escapeHtml(a.title)}" type="button">
            Practice Talking About This →
          </button>
          <button class="btn btn-ghost btn-xs mark-affair-read" type="button">
            ✓ Mark Brief Read
          </button>
        </div>
      </article>
    `
    )
    .join("");

  document.querySelectorAll(".practice-affair-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentDrill = {
        category: "Current Affairs",
        prompt: `Explain "${btn.dataset.title}" in 60 seconds: what is happening, why it matters, and one thoughtful counterpoint.`,
        hint: "Use What / So What / Now What."
      };
      renderDrill();
      switchTab("gym");
    });
  });

  document.querySelectorAll(".mark-affair-read").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.ritual.affairs = true;
      markActivity();
      renderTodayTab();
      showToast("Marked Current Affairs ritual complete!");
    });
  });
}

async function fetchLiveHeadlines() {
  const box = document.getElementById("live-feed-box");
  const status = document.getElementById("live-feed-status");
  const list = document.getElementById("live-feed-list");

  box.hidden = false;
  status.textContent = "Fetching live feeds from Wikimedia & Hacker News…";
  list.innerHTML = "";

  const items = [];
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");

  try {
    const wikiPromise = fetch(`https://api.wikimedia.org/feed/v1/wikipedia/en/featured/${y}/${m}/${d}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    const hnPromise = fetch("https://hacker-news.firebaseio.com/v0/topstories.json")
      .then((r) => (r.ok ? r.json() : []))
      .then((ids) =>
        Promise.all(
          ids.slice(0, 4).map((id) =>
            fetch(`https://hacker-news.firebaseio.com/v0/item/${id}.json`)
              .then((r) => r.json())
              .catch(() => null)
          )
        )
      )
      .catch(() => []);

    const [wikiData, hnStories] = await Promise.all([wikiPromise, hnPromise]);

    if (wikiData && Array.isArray(wikiData.news)) {
      wikiData.news.slice(0, 4).forEach((n) => {
        const cleanText = (n.story || "").replace(/<[^>]+>/g, "");
        const link = n.links?.[0]?.content_urls?.desktop?.page || "https://en.wikipedia.org/wiki/Portal:Current_events";
        if (cleanText) {
          items.push({ source: "World News (Wikimedia)", title: cleanText, url: link });
        }
      });
    }

    if (Array.isArray(hnStories)) {
      hnStories.filter(Boolean).forEach((s) => {
        items.push({
          source: "Tech & Ideas (HN)",
          title: s.title,
          url: s.url || `https://news.ycombinator.com/item?id=${s.id}`
        });
      });
    }

    if (!items.length) {
      status.textContent = "Could not reach live feeds right now (offline or blocked). Curated dossiers remain available below.";
      return;
    }

    status.textContent = `Updated ${new Date().toLocaleTimeString()}`;
    list.innerHTML = items
      .map(
        (it) => `
        <div class="live-item">
          <div class="small muted">${escapeHtml(it.source)}</div>
          <a href="${escapeHtml(it.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.title)}</a>
        </div>
      `
      )
      .join("");
  } catch {
    status.textContent = "Live feeds unavailable offline—use curated dossiers below.";
  }
}

// Lexicon & Reading
function toggleMastered(word) {
  const idx = state.masteredWords.indexOf(word);
  if (idx >= 0) {
    state.masteredWords.splice(idx, 1);
    showToast(`Moved "${word}" back to learning list.`);
  } else {
    state.masteredWords.push(word);
    state.ritual.word = true;
    showToast(`Mastered "${word}"!`);
  }
  markActivity();
  renderTodayTab();
  renderLexicon();
}

function getFilteredVocab() {
  const q = document.getElementById("vocab-search").value.trim().toLowerCase();
  const f = document.getElementById("vocab-filter").value;
  return VOCABULARY.filter((v) => {
    const mastered = state.masteredWords.includes(v.word);
    if (f === "mastered" && !mastered) return false;
    if (f === "unmastered" && mastered) return false;
    if (!q) return true;
    return (
      v.word.toLowerCase().includes(q) ||
      v.definition.toLowerCase().includes(q) ||
      v.theme.toLowerCase().includes(q)
    );
  });
}

function renderLexicon() {
  filteredVocab = getFilteredVocab();
  if (flashcardIdx >= filteredVocab.length) flashcardIdx = 0;

  renderFlashcard();
  renderVocabGrid();
  renderReadingLogs();
  renderSyllabus();
}

function renderFlashcard() {
  const stage = document.getElementById("flashcard-stage");
  const counter = document.getElementById("flashcard-counter");
  const challenge = document.getElementById("sentence-challenge");

  if (!filteredVocab.length) {
    counter.textContent = "0 / 0";
    stage.innerHTML = `<p class="muted">No vocabulary matches your current search/filter.</p>`;
    challenge.innerHTML = "";
    return;
  }

  const card = filteredVocab[flashcardIdx];
  const isMastered = state.masteredWords.includes(card.word);
  counter.textContent = `${flashcardIdx + 1} / ${filteredVocab.length}`;
  document.getElementById("mark-mastered-btn").textContent = isMastered ? "✓ Mastered" : "✓ Mark Mastered";

  if (!flashcardFlipped) {
    stage.innerHTML = `
      <span class="badge">${escapeHtml(card.theme)} · ${escapeHtml(card.pos)}</span>
      <h2 class="word-title" style="margin-top:0.65rem;">${escapeHtml(card.word)}</h2>
      <p class="word-meta">${escapeHtml(card.phonetic)}</p>
      <p class="small muted" style="margin-top:0.8rem;">Click card or "Flip Card" to reveal meaning, nuance &amp; example.</p>
    `;
  } else {
    stage.innerHTML = `
      <div class="word-head">
        <strong>${escapeHtml(card.word)}</strong>
        <span class="word-meta">${escapeHtml(card.pos)}</span>
        ${isMastered ? `<span class="badge badge-success">Mastered</span>` : ""}
      </div>
      <p>${escapeHtml(card.definition)}</p>
      <p class="small muted"><strong>Nuance:</strong> ${escapeHtml(card.nuance)}</p>
      <div class="quote-box" style="margin-bottom:0;">“${escapeHtml(card.example)}”</div>
    `;
  }

  challenge.innerHTML = `
    <p class="small">Write one original sentence using <strong>${escapeHtml(card.word)}</strong>:</p>
    <textarea id="sentence-input" rows="3" placeholder="Example: Even in volatile markets, she responded with..."></textarea>
    <div class="composer-footer">
      <span id="sentence-feedback" class="small muted"></span>
      <button id="check-sentence-btn" class="btn btn-primary btn-sm" type="button">Check Usage</button>
    </div>
  `;

  document.getElementById("check-sentence-btn").addEventListener("click", () => {
    const val = document.getElementById("sentence-input").value;
    const result = checkSentenceUsage(val, card.word);
    const fb = document.getElementById("sentence-feedback");
    fb.textContent = result.message;
    fb.style.color = result.ok ? "var(--success)" : "var(--danger)";
    if (result.ok) {
      state.ritual.word = true;
      markActivity();
      renderTodayTab();
    }
  });
}

function renderVocabGrid() {
  const grid = document.getElementById("vocab-grid");
  grid.innerHTML = filteredVocab
    .map((v) => {
      const mastered = state.masteredWords.includes(v.word);
      return `
        <article class="vocab-card ${mastered ? "mastered" : ""}">
          <div>
            <div class="card-header" style="margin-bottom:0.35rem;">
              <strong>${escapeHtml(v.word)}</strong>
              <span class="badge">${escapeHtml(v.theme)}</span>
            </div>
            <div class="word-meta" style="margin-bottom:0.4rem;">${escapeHtml(v.phonetic)} · ${escapeHtml(v.pos)}</div>
            <p class="small">${escapeHtml(v.definition)}</p>
          </div>
          <div class="btn-row">
            <button class="btn btn-ghost btn-xs vocab-speak" data-word="${escapeHtml(v.word)}" type="button">🔊 Say</button>
            <button class="btn ${mastered ? "btn-primary" : "btn-secondary"} btn-xs vocab-toggle" data-word="${escapeHtml(v.word)}" type="button">
              ${mastered ? "✓ Mastered" : "Mark Mastered"}
            </button>
          </div>
        </article>
      `;
    })
    .join("");

  grid.querySelectorAll(".vocab-speak").forEach((b) => {
    b.addEventListener("click", () => speakText(b.dataset.word));
  });
  grid.querySelectorAll(".vocab-toggle").forEach((b) => {
    b.addEventListener("click", () => toggleMastered(b.dataset.word));
  });
}

function renderReadingLogs() {
  const list = document.getElementById("reading-log-list");
  if (!state.readingLogs.length) {
    list.innerHTML = `<p class="small muted">Log books, longform essays, or podcasts with a 1-sentence takeaway to compound what you read.</p>`;
    return;
  }
  list.innerHTML = state.readingLogs
    .map(
      (item) => `
      <div class="log-item">
        <div class="log-item-head">
          <span class="badge">${escapeHtml(item.type)}</span>
          <span>${escapeHtml(item.date)}</span>
        </div>
        <strong>${escapeHtml(item.title)}</strong>
        ${item.takeaway ? `<p class="small muted" style="margin:0.25rem 0 0;">${escapeHtml(item.takeaway)}</p>` : ""}
      </div>
    `
    )
    .join("");
}

function renderSyllabus() {
  document.getElementById("syllabus-list").innerHTML = VORACIOUS_SYLLABUS.map(
    (s) => `
      <div class="syllabus-item">
        <div class="card-header" style="margin-bottom:0.15rem;">
          <strong>${escapeHtml(s.title)}</strong>
          <span class="badge badge-warm">${escapeHtml(s.category)}</span>
        </div>
        <p class="small muted" style="margin-bottom:0;">${escapeHtml(s.why)}</p>
      </div>
    `
  ).join("");
}

// Master Prompt & AI Coach
function renderPromptStudio() {
  const { focus, time, tone, interests } = state.promptConfig;
  document.getElementById("cfg-focus").value = focus;
  document.getElementById("cfg-time").value = time;
  document.getElementById("cfg-tone").value = tone;
  document.getElementById("cfg-interests").value = interests;
  document.getElementById("gemini-key-input").value = state.geminiKey || "";

  document.getElementById("master-prompt-output").textContent = buildMasterPrompt(state.promptConfig);

  const lib = document.getElementById("prompt-library");
  lib.innerHTML = FOLLOW_UP_PROMPTS.map(
    (p, idx) => `
      <div class="mini-prompt-card">
        <div class="card-header" style="margin-bottom:0.35rem;">
          <strong class="small">${escapeHtml(p.title)}</strong>
          <button class="btn btn-ghost btn-xs copy-subprompt" data-idx="${idx}" type="button">Copy</button>
        </div>
        <p class="small muted" style="margin-bottom:0;">${escapeHtml(p.prompt)}</p>
      </div>
    `
  ).join("");

  lib.querySelectorAll(".copy-subprompt").forEach((btn) => {
    btn.addEventListener("click", () => {
      const promptText = FOLLOW_UP_PROMPTS[Number(btn.dataset.idx)].prompt;
      copyText(promptText, "Follow-up prompt copied!");
    });
  });
}

async function copyText(text, toastMsg = "Copied to clipboard!") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(toastMsg);
  } catch {
    showToast("Could not access clipboard—select and copy manually.");
  }
}

async function runGeminiCoach() {
  const key = state.geminiKey.trim();
  const userMsg = document.getElementById("coach-user-input").value.trim();
  const status = document.getElementById("coach-status");
  const out = document.getElementById("coach-response");

  if (!key) {
    showToast("Add your Gemini API key first, or copy the Master Prompt on the left.");
    return;
  }
  if (!userMsg) {
    showToast("Enter a message or click one of the quick presets.");
    return;
  }

  const systemPrompt = buildMasterPrompt(state.promptConfig);
  status.textContent = "Thinking…";
  out.textContent = "";

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userMsg }] }]
        })
      }
    );
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data?.error?.message || `HTTP ${resp.status}`);
    }
    const text =
      data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("\n") || "No response text returned.";
    out.textContent = text;
    status.textContent = "Response ready.";
  } catch (err) {
    status.textContent = `Error: ${err.message}`;
  }
}

// Wire Events
function bindEvents() {
  document.getElementById("theme-toggle").addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    saveState();
    applyTheme();
  });

  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll("[data-jump-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.jumpTab));
  });

  document.querySelectorAll("[data-ritual]").forEach((cb) => {
    cb.addEventListener("change", () => {
      state.ritual[cb.dataset.ritual] = cb.checked;
      markActivity();
      renderTodayTab();
    });
  });

  document.getElementById("shuffle-wotd").addEventListener("click", () => {
    state.wotdIndex = (state.wotdIndex + 1) % VOCABULARY.length;
    saveState();
    renderTodayTab();
  });

  document.getElementById("next-upgrade").addEventListener("click", () => {
    state.upgradeIndex = (state.upgradeIndex + 1) % PHRASING_UPGRADES.length;
    saveState();
    renderTodayTab();
  });

  document.getElementById("next-model").addEventListener("click", () => {
    state.modelIndex = (state.modelIndex + 1) % MENTAL_MODELS.length;
    saveState();
    renderTodayTab();
  });

  // Gym
  document.getElementById("new-drill-btn").addEventListener("click", pickDrill);
  document.getElementById("prompt-category").addEventListener("change", pickDrill);
  document.getElementById("timer-duration").addEventListener("change", resetTimer);
  document.getElementById("timer-toggle").addEventListener("click", toggleTimer);
  document.getElementById("timer-reset").addEventListener("click", resetTimer);
  document.getElementById("mic-btn").addEventListener("click", toggleMic);
  document.getElementById("clear-gym-btn").addEventListener("click", () => {
    document.getElementById("gym-response").value = "";
  });
  document.getElementById("analyze-btn").addEventListener("click", runGymAnalysis);
  document.getElementById("save-drill-btn").addEventListener("click", savePracticeEntry);
  document.getElementById("clear-logs-btn").addEventListener("click", () => {
    state.practiceLogs = [];
    saveState();
    renderPracticeLogs();
  });

  // Current affairs
  document.getElementById("fetch-live-btn").addEventListener("click", fetchLiveHeadlines);
  document.querySelectorAll("#affairs-filters .pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      activeDomainFilter = pill.dataset.domain;
      document.querySelectorAll("#affairs-filters .pill").forEach((p) => p.classList.toggle("active", p === pill));
      renderAffairs();
    });
  });

  // Lexicon
  document.getElementById("vocab-search").addEventListener("input", () => {
    flashcardIdx = 0;
    flashcardFlipped = false;
    renderLexicon();
  });
  document.getElementById("vocab-filter").addEventListener("change", () => {
    flashcardIdx = 0;
    flashcardFlipped = false;
    renderLexicon();
  });
  document.getElementById("flashcard-stage").addEventListener("click", () => {
    flashcardFlipped = !flashcardFlipped;
    renderFlashcard();
  });
  document.getElementById("flip-card-btn").addEventListener("click", () => {
    flashcardFlipped = !flashcardFlipped;
    renderFlashcard();
  });
  document.getElementById("prev-card-btn").addEventListener("click", () => {
    if (!filteredVocab.length) return;
    flashcardIdx = (flashcardIdx - 1 + filteredVocab.length) % filteredVocab.length;
    flashcardFlipped = false;
    renderFlashcard();
  });
  document.getElementById("next-card-btn").addEventListener("click", () => {
    if (!filteredVocab.length) return;
    flashcardIdx = (flashcardIdx + 1) % filteredVocab.length;
    flashcardFlipped = false;
    renderFlashcard();
  });
  document.getElementById("mark-mastered-btn").addEventListener("click", () => {
    if (!filteredVocab.length) return;
    toggleMastered(filteredVocab[flashcardIdx].word);
  });

  // Reading log
  document.getElementById("reading-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const title = document.getElementById("read-title").value.trim();
    const type = document.getElementById("read-type").value;
    const takeaway = document.getElementById("read-takeaway").value.trim();
    if (!title) return;
    state.readingLogs.unshift({
      title,
      type,
      takeaway,
      date: new Date().toLocaleDateString()
    });
    state.readingLogs = state.readingLogs.slice(0, 30);
    state.ritual.read = true;
    markActivity();
    e.target.reset();
    renderTodayTab();
    renderReadingLogs();
    showToast("Added to your Voracious Reading Log!");
  });

  // Master Prompt Studio
  ["cfg-focus", "cfg-time", "cfg-tone", "cfg-interests"].forEach((id) => {
    document.getElementById(id).addEventListener("input", () => {
      state.promptConfig = {
        focus: document.getElementById("cfg-focus").value,
        time: document.getElementById("cfg-time").value,
        tone: document.getElementById("cfg-tone").value,
        interests: document.getElementById("cfg-interests").value
      };
      saveState();
      document.getElementById("master-prompt-output").textContent = buildMasterPrompt(state.promptConfig);
    });
  });

  document.getElementById("copy-master-prompt").addEventListener("click", () => {
    copyText(buildMasterPrompt(state.promptConfig), "Master Prompt copied!");
  });

  document.getElementById("save-key-btn").addEventListener("click", () => {
    state.geminiKey = document.getElementById("gemini-key-input").value.trim();
    saveState();
    showToast(state.geminiKey ? "Gemini key saved locally in browser." : "Gemini key cleared.");
  });

  document.querySelectorAll(".coach-preset").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.preset;
      const input = document.getElementById("coach-user-input");
      if (preset === "briefing") {
        input.value = "Start today's interactive 15-minute session (Step 1: Current Affair + Step 2: 2 Vocabulary Words).";
      } else if (preset === "critique") {
        const draft = document.getElementById("gym-response").value.trim();
        input.value = draft
          ? `Critique my Communication Gym draft for clarity, structure, and vocabulary, then rewrite it at an executive standard:\n\n"${draft}"`
          : "Give me an impromptu speaking prompt and grade my response after I reply.";
      } else if (preset === "debate") {
        input.value = "Give me a nuanced current-affairs claim and challenge me to defend or steelman one side.";
      }
      runGeminiCoach();
    });
  });

  document.getElementById("run-coach-btn").addEventListener("click", runGeminiCoach);

  document.getElementById("reset-progress-btn").addEventListener("click", () => {
    if (!confirm("Reset your local streak, mastered words, and logs?")) return;
    localStorage.removeItem(STORAGE_KEY);
    state = structuredClone(DEFAULT_STATE);
    syncDailyRollover();
    init();
    showToast("Local progress reset.");
  });
}

function init() {
  syncDailyRollover();
  applyTheme();
  renderHeaderStats();
  renderTodayTab();
  renderFrameworks();
  renderDrill();
  resetTimer();
  renderPracticeLogs();
  renderAffairs();
  renderLexicon();
  renderPromptStudio();
}

bindEvents();
init();
