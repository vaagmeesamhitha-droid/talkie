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

// Conversational Doubt Drawer & Multi-turn Coach state
let activeDoubtContext = null;
let doubtHistory = [];
let coachHistory = [];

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
    <div class="plain-box"><strong>In plain words:</strong> ${escapeHtml(w.simpleExplain)}</div>
    ${
      w.dialogue
        ? `<div class="dialogue-mini">
            ${w.dialogue.map((d) => `<div><strong>${escapeHtml(d.speaker)}:</strong> “${escapeHtml(d.text)}”</div>`).join("")}
          </div>`
        : ""
    }
    <p class="small muted"><strong>Tip:</strong> ${escapeHtml(w.nuance)}</p>
    <div class="btn-row">
      <button class="btn btn-secondary btn-xs" id="wotd-speak-btn" type="button">🔊 Pronounce</button>
      <button class="btn ${isMastered ? "btn-primary" : "btn-ghost"} btn-xs" id="wotd-master-btn" type="button">
        ${isMastered ? "✓ Mastered" : "Mark Mastered"}
      </button>
      <button class="btn btn-ghost btn-xs" id="wotd-doubt-btn" type="button">💬 Ask a doubt</button>
    </div>
  `;

  document.getElementById("wotd-speak-btn").addEventListener("click", () => speakText(w.word));
  document.getElementById("wotd-master-btn").addEventListener("click", () => toggleMastered(w.word));
  document.getElementById("wotd-doubt-btn").addEventListener("click", () => openDoubtDrawer({ type: "word", item: w }));

  // Daily briefing
  const b = CURRENT_AFFAIRS[state.briefIndex % CURRENT_AFFAIRS.length];
  document.getElementById("daily-brief-container").innerHTML = `
    <span class="badge badge-warm">${escapeHtml(b.domain)}</span>
    <h3 class="mt-md">${escapeHtml(b.title)}</h3>
    <div class="plain-box"><strong>Simple breakdown:</strong> ${escapeHtml(b.simpleExplain)}</div>
    <p class="small"><strong>Why it matters:</strong> ${escapeHtml(b.whyItMatters)}</p>
    ${
      b.article
        ? `<a class="article-link-box" href="${escapeHtml(b.article.url)}" target="_blank" rel="noopener noreferrer">
            <div class="small muted">📖 READ REAL ARTICLE · ${escapeHtml(b.article.source)}</div>
            <strong>${escapeHtml(b.article.title)} →</strong>
          </a>`
        : ""
    }
    <div class="btn-row">
      <button class="btn btn-secondary btn-xs" id="daily-brief-doubt-btn" type="button">💬 Ask a doubt about this</button>
    </div>
  `;
  document.getElementById("daily-brief-doubt-btn").addEventListener("click", () => openDoubtDrawer({ type: "affair", item: b }));

  // Phrasing upgrade
  const up = PHRASING_UPGRADES[state.upgradeIndex % PHRASING_UPGRADES.length];
  document.getElementById("upgrade-container").innerHTML = `
    <div class="upgrade-pair">
      <div class="upgrade-bad"><strong>Instead of:</strong> “${escapeHtml(up.weak)}”</div>
      <div class="upgrade-good"><strong>Try:</strong> “${escapeHtml(up.strong)}”</div>
      <p class="small"><strong>Why this sounds better:</strong> ${escapeHtml(up.simpleExplain || up.lesson)}</p>
      <div>
        <button class="btn btn-ghost btn-xs" id="upgrade-doubt-btn" type="button">💬 Ask a doubt</button>
      </div>
    </div>
  `;
  document.getElementById("upgrade-doubt-btn").addEventListener("click", () => openDoubtDrawer({ type: "upgrade", item: up }));

  // Mental model
  const mm = MENTAL_MODELS[state.modelIndex % MENTAL_MODELS.length];
  document.getElementById("model-container").innerHTML = `
    <h3>${escapeHtml(mm.name)}</h3>
    <div class="plain-box"><strong>Think of it like this:</strong> ${escapeHtml(mm.simpleExplain || mm.summary)}</div>
    <p class="small muted"><strong>Real-world use:</strong> ${escapeHtml(mm.application)}</p>
    ${
      mm.article
        ? `<a class="article-link-box" href="${escapeHtml(mm.article.url)}" target="_blank" rel="noopener noreferrer">
            <div class="small muted">📖 ESSAY · ${escapeHtml(mm.article.source)}</div>
            <strong>${escapeHtml(mm.article.title)} →</strong>
          </a>`
        : ""
    }
    <button class="btn btn-ghost btn-xs" id="model-doubt-btn" type="button">💬 Ask a doubt</button>
  `;
  document.getElementById("model-doubt-btn").addEventListener("click", () => openDoubtDrawer({ type: "model", item: mm }));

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
        <div class="plain-box">
          <strong>In simple words:</strong> ${escapeHtml(a.simpleExplain)}
        </div>
        <div class="affair-section-label">Why It Matters</div>
        <p class="small">${escapeHtml(a.whyItMatters)}</p>
        <div class="affair-section-label">How to Talk About It</div>
        <ul class="affair-points">
          ${a.talkingPoints.map((tp) => `<li>${escapeHtml(tp)}</li>`).join("")}
        </ul>
        <div class="affair-section-label">The Other Side (Steelman)</div>
        <p class="small muted">${escapeHtml(a.steelman)}</p>
        ${
          a.article
            ? `<a class="article-link-box" href="${escapeHtml(a.article.url)}" target="_blank" rel="noopener noreferrer">
                <div class="small muted">📖 REAL ARTICLE · ${escapeHtml(a.article.source)}${a.article.author ? ` (${escapeHtml(a.article.author)})` : ""}</div>
                <strong>${escapeHtml(a.article.title)} →</strong>
                <div class="small muted" style="margin-top:0.2rem;">${escapeHtml(a.article.blurb)}</div>
              </a>`
            : ""
        }
        <div class="btn-row mt-md">
          <button class="btn btn-primary btn-xs doubt-affair-btn" data-id="${escapeHtml(a.id)}" type="button">
            💬 Ask a doubt
          </button>
          <button class="btn btn-secondary btn-xs practice-affair-btn" data-title="${escapeHtml(a.title)}" type="button">
            Practice Explaining →
          </button>
          <button class="btn btn-ghost btn-xs mark-affair-read" type="button">
            ✓ Mark Read
          </button>
        </div>
      </article>
    `
    )
    .join("");

  document.querySelectorAll(".doubt-affair-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = CURRENT_AFFAIRS.find((x) => x.id === btn.dataset.id);
      if (item) openDoubtDrawer({ type: "affair", item });
    });
  });

  document.querySelectorAll(".practice-affair-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentDrill = {
        category: "Current Affairs",
        prompt: `Explain "${btn.dataset.title}" to a friend in simple words: what's going on, why it matters, and one other side to keep in mind.`,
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
  status.textContent = "Fetching live articles from Wikimedia & Hacker News…";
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
      status.textContent = "Could not reach live feeds right now (offline or blocked). Curated articles below are ready.";
      return;
    }

    status.textContent = `Updated ${new Date().toLocaleTimeString()}`;
    list.innerHTML = items
      .map(
        (it, idx) => `
        <div class="live-item">
          <div class="small muted">${escapeHtml(it.source)}</div>
          <a href="${escapeHtml(it.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.title)}</a>
          <div style="margin-top:0.45rem;">
            <button class="btn btn-ghost btn-xs live-doubt-btn" data-idx="${idx}" type="button">💬 Explain simply / Ask doubt</button>
          </div>
        </div>
      `
      )
      .join("");

    list.querySelectorAll(".live-doubt-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const it = items[Number(btn.dataset.idx)];
        openDoubtDrawer({ type: "headline", item: it });
      });
    });
  } catch {
    status.textContent = "Live feeds unavailable offline—use curated articles below.";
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
      <p class="small muted" style="margin-top:0.8rem;">Click card or "Flip Card" to see a simple explanation &amp; example conversation.</p>
    `;
  } else {
    stage.innerHTML = `
      <div class="word-head">
        <strong>${escapeHtml(card.word)}</strong>
        <span class="word-meta">${escapeHtml(card.pos)}</span>
        ${isMastered ? `<span class="badge badge-success">Mastered</span>` : ""}
      </div>
      <p><strong>In plain words:</strong> ${escapeHtml(card.simpleExplain)}</p>
      <p class="small muted"><strong>Dictionary note:</strong> ${escapeHtml(card.definition)}</p>
      <div class="quote-box" style="margin-bottom:0;">“${escapeHtml(card.example)}”</div>
    `;
  }

  challenge.innerHTML = `
    <p class="small">Write one casual sentence using <strong>${escapeHtml(card.word)}</strong>:</p>
    <textarea id="sentence-input" rows="3" placeholder="Try writing how you'd actually say it to a friend..."></textarea>
    <div class="composer-footer">
      <span id="sentence-feedback" class="small muted"></span>
      <div class="btn-row">
        <button id="card-doubt-btn" class="btn btn-ghost btn-sm" type="button">💬 Ask a doubt</button>
        <button id="check-sentence-btn" class="btn btn-primary btn-sm" type="button">Check Usage</button>
      </div>
    </div>
  `;

  document.getElementById("card-doubt-btn").addEventListener("click", () => openDoubtDrawer({ type: "word", item: card }));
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
            <p class="small">${escapeHtml(v.simpleExplain)}</p>
          </div>
          <div class="btn-row">
            <button class="btn btn-ghost btn-xs vocab-speak" data-word="${escapeHtml(v.word)}" type="button">🔊 Say</button>
            <button class="btn btn-ghost btn-xs vocab-doubt" data-word="${escapeHtml(v.word)}" type="button">💬 Doubt</button>
            <button class="btn ${mastered ? "btn-primary" : "btn-secondary"} btn-xs vocab-toggle" data-word="${escapeHtml(v.word)}" type="button">
              ${mastered ? "✓ Mastered" : "Master"}
            </button>
          </div>
        </article>
      `;
    })
    .join("");

  grid.querySelectorAll(".vocab-speak").forEach((b) => {
    b.addEventListener("click", () => speakText(b.dataset.word));
  });
  grid.querySelectorAll(".vocab-doubt").forEach((b) => {
    b.addEventListener("click", () => {
      const w = VOCABULARY.find((item) => item.word === b.dataset.word);
      if (w) openDoubtDrawer({ type: "word", item: w });
    });
  });
  grid.querySelectorAll(".vocab-toggle").forEach((b) => {
    b.addEventListener("click", () => toggleMastered(b.dataset.word));
  });
}

function renderReadingLogs() {
  const list = document.getElementById("reading-log-list");
  if (!state.readingLogs.length) {
    list.innerHTML = `<p class="small muted">Log articles, essays, or books with a 1-sentence takeaway to remember what you read.</p>`;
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
          <a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer" style="font-weight:700; color:var(--accent); text-decoration:none;">
            ${escapeHtml(s.title)} ↗
          </a>
          <span class="badge badge-warm">${escapeHtml(s.category)}</span>
        </div>
        <p class="small muted" style="margin-bottom:0;">${escapeHtml(s.why)}</p>
      </div>
    `
  ).join("");
}

// Interactive Conversational Doubt Drawer
function openDoubtDrawer(ctx = { type: "general", item: null }) {
  activeDoubtContext = ctx;
  doubtHistory = [];
  const drawer = document.getElementById("doubt-drawer");
  const titleEl = document.getElementById("doubt-topic-title");
  const noteEl = document.getElementById("doubt-mode-note");

  drawer.hidden = false;
  noteEl.textContent = state.geminiKey.trim()
    ? "Live Gemini AI chat connected"
    : "Instant built-in Q&A · Add Gemini key in Prompt tab for open AI chat";

  let intro = "";
  let chips = [];

  if (ctx.type === "word") {
    const w = ctx.item;
    titleEl.textContent = `Word: ${w.word}`;
    intro = `Hey! Let's chat about "${w.word}" (${w.phonetic}).\n\nIn simple terms: ${w.simpleExplain}\n\nHow does it feel? Ask me any doubt—even "give me another example" or "when would I sound weird using this?"`;
    chips = [
      ...(w.faqs || []).map((f) => f.q),
      "Show me how it sounds in casual conversation",
      "Give me a quick test sentence to fill in"
    ];
  } else if (ctx.type === "affair") {
    const a = ctx.item;
    titleEl.textContent = a.domain;
    intro = `Let's unpack "${a.title}" without any confusing jargon.\n\n${a.simpleExplain}\n\nClick one of the common doubts below or ask me whatever feels fuzzy!`;
    chips = [
      ...(a.faqs || []).map((f) => f.q),
      "What's the other side of this issue?",
      "Give me 2 simple things I can say about this"
    ];
  } else if (ctx.type === "upgrade") {
    const u = ctx.item;
    titleEl.textContent = "Phrasing Upgrade";
    intro = `Here's why the second sentence lands stronger:\n\n${u.simpleExplain}\n\nAny doubts on how to adapt this style to your own voice?`;
    chips = ["Why are hedge words like 'basically' bad?", "Give me another simple example"];
  } else if (ctx.type === "model") {
    const m = ctx.item;
    titleEl.textContent = m.name;
    intro = `Think of "${m.name}" like this:\n\n${m.simpleExplain}\n\nWant to see how you'd use it in daily life or news? Ask away!`;
    chips = ["How do I use this in everyday life?", "Where can I read more about this?"];
  } else if (ctx.type === "headline") {
    const h = ctx.item;
    titleEl.textContent = "Live Headline";
    intro = `You clicked on: "${h.title}" (${h.source}).\n\nTell me what part feels confusing, or click "Copy doubt for Gemini/ChatGPT" (or add a Gemini key) and I'll break down the backstory in plain English!`;
    chips = ["Explain what's happening simply", "Why should regular people care?"];
  } else {
    titleEl.textContent = "Ask any doubt";
    intro = `Hey! Ask me anything about a word, a current affair, how to phrase something clearly, or what to read next. No question is too basic.`;
    chips = [
      "How do I stop saying 'um' and 'basically'?",
      "How do I start reading more consistently?",
      "How can I sound smarter without using big words?"
    ];
  }

  doubtHistory.push({ role: "assistant", text: intro });
  renderDoubtMessages();
  renderDoubtChips(chips);
  document.getElementById("doubt-input").focus();
}

function renderDoubtMessages() {
  const box = document.getElementById("doubt-messages");
  box.innerHTML = doubtHistory
    .map(
      (m) => `
      <div class="chat-msg ${m.role === "user" ? "user" : "assistant"}">
        <div class="chat-bubble">${escapeHtml(m.text)}</div>
      </div>
    `
    )
    .join("");
  box.scrollTop = box.scrollHeight;
}

function renderDoubtChips(chips) {
  const box = document.getElementById("doubt-chips");
  box.innerHTML = chips
    .slice(0, 4)
    .map((c) => `<button class="chip-btn" type="button">${escapeHtml(c)}</button>`)
    .join("");
  box.querySelectorAll(".chip-btn").forEach((btn) => {
    btn.addEventListener("click", () => handleDoubtSubmit(btn.textContent));
  });
}

function buildLocalDoubtReply(question, ctx) {
  const q = question.toLowerCase();

  if (ctx?.type === "word") {
    const w = ctx.item;
    const matchedFaq = (w.faqs || []).find((f) => f.q.toLowerCase() === q);
    if (matchedFaq) return matchedFaq.a;
    if (q.includes("casual") || q.includes("conversation") || q.includes("dialogue") || q.includes("example")) {
      const lines = (w.dialogue || []).map((d) => `${d.speaker}: "${d.text}"`).join("\n");
      return `Here's how "${w.word}" sounds naturally between two friends:\n\n${lines || w.example}\n\nWant to try writing your own sentence?`;
    }
    if (q.includes("test") || q.includes("fill")) {
      return `Try finishing this sentence out loud or in chat:\n\n"Everyone missed the real problem, so her question felt really ________." (Answer: ${w.word} — or try making your own!)`;
    }
    if (q.includes("simple") || q.includes("mean")) {
      return `In everyday words: ${w.simpleExplain}\n\nQuick tip: ${w.nuance}`;
    }
    return `Good question! Here's the quick breakdown for "${w.word}":\n• Plain meaning: ${w.simpleExplain}\n• Example: "${w.example}"\n• Tip: ${w.nuance}\n\n(If you want an open-ended back-and-forth AI answer to "${question}", add a free Gemini key in the Master Prompt tab or click "Copy doubt for Gemini/ChatGPT" below!)`;
  }

  if (ctx?.type === "affair") {
    const a = ctx.item;
    const matchedFaq = (a.faqs || []).find((f) => f.q.toLowerCase() === q);
    if (matchedFaq) return matchedFaq.a;
    if (q.includes("other side") || q.includes("steelman") || q.includes("critics")) {
      return `Great instinct to check the other side! Here's the strongest counterargument:\n\n${a.steelman}`;
    }
    if (q.includes("say") || q.includes("talking") || q.includes("conversation")) {
      return `Two easy things you can bring up naturally:\n\n1. ${a.talkingPoints[0]}\n2. ${a.talkingPoints[1] || a.whyItMatters}`;
    }
    if (q.includes("simple") || q.includes("plain") || q.includes("matter")) {
      return `Here's the simple version:\n\n${a.simpleExplain}\n\nAnd why it affects real life: ${a.whyItMatters}`;
    }
    return `Here's what helps clarify "${a.title}":\n\n${a.simpleExplain}\n\nIf you'd like to dive deeper, check the real article by ${a.article?.source || "the source"} on the card—or add a Gemini key in the Prompt tab to ask custom follow-ups!`;
  }

  if (ctx?.type === "upgrade") {
    return `Hedge words like "basically", "kind of", and "really" tell the listener "I'm not fully sure of my own point." Replacing them with one clear reason makes you sound calm and trustworthy right away.`;
  }

  if (ctx?.type === "model") {
    return `${ctx.item.simpleExplain}\n\nReal-life example: ${ctx.item.application}`;
  }

  if (q.includes("um") || q.includes("basically") || q.includes("filler")) {
    return `The #1 trick to kill "um" and "basically": replace them with a 1-second silent pause! Silence feels long to you, but to listeners it makes you look thoughtful and composed.`;
  }
  if (q.includes("reading") || q.includes("consistent") || q.includes("voracious")) {
    return `Don't force yourself through boring 500-page books! Start with one 5-minute essay you're genuinely curious about (check the Real Articles in Current Affairs or Paul Graham's essays) and write 1 sentence about what surprised you.`;
  }
  if (q.includes("big words") || q.includes("smart")) {
    return `Great speakers use simple words 95% of the time! Clarity beats complexity. Just learn 1 precision word a day (like "pragmatic" or "nuanced") and use it only when it says in 1 word what would take 6.`;
  }

  return `That's a great doubt! For open-ended questions like "${question}", paste your free Gemini API key in the **Master Prompt & AI Coach** tab for live AI replies—or click **Copy doubt for Gemini/ChatGPT** right below to paste it straight into your AI chat!`;
}

async function handleDoubtSubmit(rawText) {
  const question = rawText.trim();
  if (!question) return;

  doubtHistory.push({ role: "user", text: question });
  renderDoubtMessages();
  document.getElementById("doubt-input").value = "";

  const key = state.geminiKey.trim();
  if (!key) {
    const reply = buildLocalDoubtReply(question, activeDoubtContext);
    doubtHistory.push({ role: "assistant", text: reply });
    renderDoubtMessages();
    return;
  }

  doubtHistory.push({ role: "assistant", text: "Thinking…" });
  renderDoubtMessages();

  const contextSummary = activeDoubtContext?.item
    ? JSON.stringify(activeDoubtContext.item)
    : "General communication, vocabulary, current affairs, and voracious reading mentor.";

  const systemText = `You are a warm, friendly Intellectual Mentor having a casual, clear conversation.
Rule 1: Explain everything in simple everyday English with relatable analogies.
Rule 2: Keep replies concise (3-6 sentences max) and invite follow-up doubts naturally.
Current topic context: ${contextSummary}`;

  const contents = doubtHistory
    .slice(0, -1)
    .map((m) => ({
      role: m.role === "user" ? "user" : "model",
      parts: [{ text: m.text }]
    }));

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemText }] },
          contents
        })
      }
    );
    const data = await resp.json();
    if (!resp.ok) throw new Error(data?.error?.message || `HTTP ${resp.status}`);
    const text =
      data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("\n") || "I didn't catch that—try rephrasing?";
    doubtHistory[doubtHistory.length - 1] = { role: "assistant", text };
  } catch (err) {
    doubtHistory[doubtHistory.length - 1] = {
      role: "assistant",
      text: `${buildLocalDoubtReply(question, activeDoubtContext)}\n\n(Note: Gemini API returned "${err.message}")`
    };
  }
  renderDoubtMessages();
}

// Master Prompt & Multi-turn AI Coach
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

function renderCoachMessages() {
  const box = document.getElementById("coach-chat-messages");
  if (!coachHistory.length) {
    box.innerHTML = `
      <div class="chat-msg assistant">
        <div class="chat-bubble">
          Hey! Whenever you add your free Gemini API key above, we can chat back-and-forth here—ask doubts, break down real articles in plain English, or practice speaking one bit at a time.
        </div>
      </div>
    `;
    return;
  }
  box.innerHTML = coachHistory
    .map(
      (m) => `
      <div class="chat-msg ${m.role === "user" ? "user" : "assistant"}">
        <div class="chat-bubble">${escapeHtml(m.text)}</div>
      </div>
    `
    )
    .join("");
  box.scrollTop = box.scrollHeight;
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
  const inputEl = document.getElementById("coach-user-input");
  const userMsg = inputEl.value.trim();
  const status = document.getElementById("coach-status");

  if (!key) {
    showToast("Add your Gemini API key first, or copy the Master Prompt on the left.");
    return;
  }
  if (!userMsg) {
    showToast("Type a message or click one of the quick presets.");
    return;
  }

  coachHistory.push({ role: "user", text: userMsg });
  inputEl.value = "";
  renderCoachMessages();

  const systemPrompt = buildMasterPrompt(state.promptConfig);
  status.textContent = "Thinking…";

  const contents = coachHistory.map((m) => ({
    role: m.role === "user" ? "user" : "model",
    parts: [{ text: m.text }]
  }));

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents
        })
      }
    );
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data?.error?.message || `HTTP ${resp.status}`);
    }
    const text =
      data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("\n") || "No response text returned.";
    coachHistory.push({ role: "assistant", text });
    renderCoachMessages();
    status.textContent = "Your turn—ask a doubt or reply below!";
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

  document.getElementById("open-doubt-top").addEventListener("click", () => openDoubtDrawer({ type: "general", item: null }));
  document.getElementById("doubt-close-btn").addEventListener("click", () => {
    document.getElementById("doubt-drawer").hidden = true;
  });
  document.getElementById("doubt-reset-btn").addEventListener("click", () => {
    openDoubtDrawer(activeDoubtContext || { type: "general", item: null });
  });
  document.getElementById("doubt-form").addEventListener("submit", (e) => {
    e.preventDefault();
    handleDoubtSubmit(document.getElementById("doubt-input").value);
  });
  document.getElementById("doubt-copy-btn").addEventListener("click", () => {
    const topicLabel = document.getElementById("doubt-topic-title").textContent;
    const lastUser = [...doubtHistory].reverse().find((m) => m.role === "user")?.text || "[Write your doubt here]";
    const snippet = `Explain "${topicLabel}" to me in simple, everyday English like a friendly conversation. My doubt is: ${lastUser}\n(Give an analogy, keep it brief, and ask if I have any follow-up doubts.)`;
    copyText(snippet, "Doubt prompt copied—paste into Gemini or ChatGPT!");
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

  document.getElementById("coach-clear-btn").addEventListener("click", () => {
    coachHistory = [];
    renderCoachMessages();
    document.getElementById("coach-status").textContent = "Started a fresh conversation.";
  });

  document.querySelectorAll(".coach-preset").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.preset;
      const input = document.getElementById("coach-user-input");
      if (preset === "briefing") {
        input.value = "Start Bit 1 only—share one real topic or article in plain English with a simple analogy, then ask me for my thoughts or doubts.";
      } else if (preset === "critique") {
        const draft = document.getElementById("gym-response").value.trim();
        input.value = draft
          ? `Coach me warmly on my Communication Gym draft—what worked well, where did I sound unsure, and how would you say it simply?\n\n"${draft}"`
          : "Give me an easy 60-second question to practice, then wait for my reply.";
      } else if (preset === "debate") {
        input.value = "Share a real current-affairs debate in 3 simple sentences and ask what side I lean toward, so we can talk it through.";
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
  renderCoachMessages();
}

bindEvents();
init();
