const FILLER_PATTERNS = [
  { label: "basically", regex: /\bbasically\b/gi },
  { label: "actually", regex: /\bactually\b/gi },
  { label: "literally", regex: /\bliterally\b/gi },
  { label: "kind of", regex: /\bkind of\b/gi },
  { label: "sort of", regex: /\bsort of\b/gi },
  { label: "very", regex: /\bvery\b/gi },
  { label: "really", regex: /\breally\b/gi },
  { label: "just", regex: /\bjust\b/gi },
  { label: "a lot", regex: /\ba lot\b/gi },
  { label: "stuff / things", regex: /\b(stuff|things)\b/gi },
  { label: "um / uh", regex: /\b(um+|uh+)\b/gi },
  { label: "you know", regex: /\byou know\b/gi }
];

const SIGNPOST_REGEX =
  /\b(first|second|third|because|therefore|however|although|for example|for instance|in short|ultimately|specifically|consequently|moreover)\b/gi;

export function analyzeRhetoric(text, targetWord = "", vocabList = []) {
  const cleaned = text.trim();
  if (!cleaned) {
    return { empty: true };
  }

  const words = cleaned.match(/[A-Za-zÀ-ÖØ-öø-ÿ'-]+/g) || [];
  const wordCount = words.length;
  const sentences = cleaned
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const sentenceCount = Math.max(sentences.length, 1);
  const avgSentenceLen = Math.round((wordCount / sentenceCount) * 10) / 10;

  const normalizedWords = words.map((w) => w.toLowerCase());
  const uniqueWords = new Set(normalizedWords);
  const lexicalDiversity = wordCount > 0 ? Math.round((uniqueWords.size / wordCount) * 100) : 0;
  const estSeconds = Math.max(1, Math.round((wordCount / 135) * 60));

  const fillersFound = [];
  let totalFillers = 0;
  for (const item of FILLER_PATTERNS) {
    const matches = cleaned.match(item.regex);
    if (matches && matches.length > 0) {
      totalFillers += matches.length;
      fillersFound.push(`${item.label} (${matches.length})`);
    }
  }

  const signposts = cleaned.match(SIGNPOST_REGEX) || [];
  const targetUsed =
    targetWord && new RegExp(`\\b${escapeRegex(targetWord.slice(0, Math.max(4, targetWord.length - 1)))}`, "i").test(cleaned);

  const usedLexiconWords = vocabList
    .map((v) => v.word)
    .filter((w) => new RegExp(`\\b${escapeRegex(w)}\\b`, "i").test(cleaned));

  const suggestions = [];
  if (wordCount < 35) {
    suggestions.push("Expand your answer slightly (aim for 70–140 words for a strong 45–60 second response with a concrete example).");
  } else if (wordCount > 220) {
    suggestions.push("Trim for laconic punch—strong 60-second answers land between 100 and 150 words.");
  } else {
    suggestions.push(`Good spoken length (~${estSeconds}s at a measured 135 wpm pace).`);
  }

  if (avgSentenceLen > 24) {
    suggestions.push(`Your average sentence is ${avgSentenceLen} words. Break long clauses into crisp 12–18 word sentences for clarity.`);
  } else if (avgSentenceLen < 9 && wordCount > 30) {
    suggestions.push("Sentences are quite short—combine a couple with cause-and-effect transitions ('because', 'although').");
  }

  if (totalFillers > 0) {
    suggestions.push(`Cut or replace ${totalFillers} filler/hedge word(s): ${fillersFound.join(", ")}. Replace 'very X' with one exact adjective.`);
  } else {
    suggestions.push("Zero common filler or hedge words detected—clean, decisive diction.");
  }

  if (signposts.length === 0 && wordCount > 30) {
    suggestions.push("Add logical signposts ('First', 'Because', 'For example', 'Therefore') so listeners can follow your structure effortlessly.");
  } else if (signposts.length > 0) {
    suggestions.push(`Strong structural signposting (${signposts.length} transition cues detected).`);
  }

  if (targetWord) {
    if (targetUsed) {
      suggestions.push(`Nice—you incorporated today's target word (${targetWord}) directly into your argument.`);
    } else {
      suggestions.push(`Challenge: revise one sentence to weave in today's target word "${targetWord}".`);
    }
  }

  return {
    empty: false,
    wordCount,
    sentenceCount,
    avgSentenceLen,
    lexicalDiversity,
    estSeconds,
    totalFillers,
    fillersFound,
    signpostCount: signposts.length,
    targetUsed,
    usedLexiconWords,
    suggestions
  };
}

export function checkSentenceUsage(sentence, word) {
  const trimmed = sentence.trim();
  if (!trimmed) {
    return { ok: false, message: "Write a full sentence first." };
  }
  const wordCount = (trimmed.match(/[A-Za-z'-]+/g) || []).length;
  const stem = word.toLowerCase().slice(0, Math.max(4, word.length - 2));
  const usesWord = new RegExp(`\\b${escapeRegex(stem)}[a-z]*\\b`, "i").test(trimmed);

  if (!usesWord) {
    return {
      ok: false,
      message: `Include "${word}" (or a clear grammatical form of it) inside your sentence.`
    };
  }
  if (wordCount < 7) {
    return {
      ok: false,
      message: `You included "${word}", but make the sentence longer (7+ words) with context that reveals its meaning.`
    };
  }
  return {
    ok: true,
    message: `Strong! Using "${word}" in a ${wordCount}-word contextual sentence locks it into active vocabulary.`
  };
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
