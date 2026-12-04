# Eloquence Studio

**A daily intellectual gym to sharpen communication, master precision vocabulary, understand current affairs, and cultivate voracious reading habits.**

Zero-build, static web application (HTML5 + CSS3 + ES6 Modules) ready to run locally or deploy directly to **GitHub Pages**.

---

## Features

1. **Today's Briefing**
   - 15-minute daily checklist & streak tracker persisted in `localStorage`.
   - Daily spotlight on one precision word, one worldview briefing, one phrasing upgrade ("Instead of X, say Y"), and one mental model.
2. **Communication Gym**
   - Structured frameworks (**PREP**, **Pyramid Principle**, **What / So What / Now What**, **Acknowledge & Pivot**).
   - Impromptu speaking & writing timer (60s / 90s / 2 min).
   - Optional browser **Web Speech API** voice-to-text dictation.
   - Instant client-side **Rhetoric & Clarity Audit** (word count, speaking pace, lexical diversity, average sentence length, filler/hedge word detection, structural signposts, and target vocabulary check).
3. **Current Affairs & Worldview**
   - Multi-domain analytical dossiers (Technology & AI, Geopolitics, Economics & Policy, Science & Energy, Culture & Media) complete with dinner-table talking points and steelman counterarguments.
   - One-click **Live Headlines** fetcher pulling from public Wikimedia Current Events & Hacker News APIs.
4. **Lexicon & Voracious Reading**
   - Interactive active-recall flashcards, pronunciation via Web Speech Synthesis, and a **"Use It in a Sentence"** validator.
   - Curated syllabus of high-signal publications & books plus a personal **Voracious Reading Log**.
5. **Master Prompt Studio & Optional AI Coach**
   - Customizable **Master Prompt** for Gemini, ChatGPT, or Claude.
   - Optional in-browser **BYO Gemini API Key** coach (key stored only in your browser's `localStorage`).

---

## Run Locally

Because the app uses native ES modules (`type="module"`), serve it over HTTP rather than `file://`:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000` in your browser.

---

## Deploy to GitHub Pages

1. Push this repository to GitHub.
2. Open **Settings → Pages** in your GitHub repository.
3. Under **Build and deployment**, select **Deploy from a branch**, choose `main` and `/ (root)`, and save.
