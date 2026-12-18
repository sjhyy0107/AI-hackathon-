import { KOREAN_GLOSSARY, type TargetCode } from "./ellis-config";
import type { Hole, TargetError } from "./types";

/**
 * Target form(should / shouldn't, must / must not, have to / don't have to) 규칙 탐지기와
 * 한국어 어휘 공백(hole) 탐지기. API 키가 없을 때(데모 모드)는 이 규칙만으로 Ellis가 동작합니다.
 */

const BASE_VERBS = [
  "use", "save", "reduce", "protect", "help", "make", "cause", "recycle", "plant", "turn", "buy", "walk", "take",
  "stop", "change", "go", "become", "ride", "drive", "throw", "cut", "burn", "waste", "think", "try", "keep",
  "bring", "carry", "eat", "drink", "watch", "study", "learn", "pay", "remember", "tell", "give", "live", "work",
  "clean", "pick", "close", "open", "leave", "unplug", "choose", "join", "share", "grow", "build", "start",
  "care", "worry", "act", "pollute", "destroy", "litter", "kill", "hurt", "wear", "practice", "play", "run",
  "fly", "travel", "spend", "make", "do", "have", "get", "put", "set", "find", "need", "want", "move", "stay",
  "switch", "fix", "wash", "reuse", "sort", "separate", "control", "plan", "listen", "read", "write", "teach",
];

const IRREGULAR: Record<string, string[]> = {
  go: ["went", "gone"], make: ["made"], take: ["took", "taken"], buy: ["bought"], become: ["became"],
  ride: ["rode", "ridden"], drive: ["drove", "driven"], throw: ["threw", "thrown"], think: ["thought"],
  keep: ["kept"], bring: ["brought"], eat: ["ate", "eaten"], drink: ["drank", "drunk"], pay: ["paid"],
  tell: ["told"], give: ["gave", "given"], leave: ["left"], choose: ["chose", "chosen"], grow: ["grew", "grown"],
  build: ["built"], wear: ["wore", "worn"], run: ["ran"], fly: ["flew", "flown"], spend: ["spent"],
  do: ["did", "done"], have: ["had"], get: ["got", "gotten"], find: ["found"], teach: ["taught"], write: ["wrote", "written"],
};

function inflections(base: string): string[] {
  const out = new Set<string>();
  // 3인칭 단수
  if (/(s|sh|ch|x|z|o)$/.test(base)) out.add(base + "es");
  else if (/[^aeiou]y$/.test(base)) out.add(base.slice(0, -1) + "ies");
  else out.add(base + "s");
  // -ing
  if (/ie$/.test(base)) out.add(base.slice(0, -2) + "ying");
  else if (/[^aeiou]e$/.test(base) && base !== "be") out.add(base.slice(0, -1) + "ing");
  else if (/^[^aeiou]*[aeiou][bdgmnprt]$/.test(base) && base.length <= 4) out.add(base + base.slice(-1) + "ing");
  else out.add(base + "ing");
  // -ed
  if (/e$/.test(base)) out.add(base + "d");
  else if (/[^aeiou]y$/.test(base)) out.add(base.slice(0, -1) + "ied");
  else if (/^[^aeiou]*[aeiou][bdgmnprt]$/.test(base) && base.length <= 4) out.add(base + base.slice(-1) + "ed");
  else out.add(base + "ed");
  for (const irr of IRREGULAR[base] ?? []) out.add(irr);
  out.delete(base);
  return [...out];
}

/** 비원형 동사 → 원형 */
export const TO_BASE: Record<string, string> = (() => {
  const map: Record<string, string> = { has: "have", is: "be", are: "be", was: "be", were: "be", being: "be", been: "be" };
  for (const b of BASE_VERBS) for (const f of inflections(b)) if (!(f in map)) map[f] = b;
  return map;
})();

const BASE_SET = new Set(BASE_VERBS);
export function isBaseVerb(w: string) {
  return BASE_SET.has(w.toLowerCase());
}

/** 시험·퀴즈용 동사 변형 목록 */
export function verbForms(base: string): string[] {
  const b = base.toLowerCase();
  return [b, ...inflections(b).slice(0, 2), `to ${b}`];
}

function keepCase(original: string, fixed: string): string {
  if (/^[A-Z]/.test(original)) return fixed.charAt(0).toUpperCase() + fixed.slice(1);
  return fixed;
}

const SING_SUBJ =
  "he|she|it|everyone|everybody|someone|somebody|nobody|each person|every person|my (?:mom|dad|mother|father|brother|sister|friend|teacher|family|school)|our (?:school|town|city|country|family)|the (?:government|world|earth|company|factory|country|city|school)|this (?:country|city|company|town)";
const PLUR_SUBJ =
  "i|you|we|they|people|students|children|countries|factories|companies|cars|families|adults|kids|[a-z]+ers|[a-z]+ies";
const MODAL_RE = "should|shouldn't|must|mustn't";
const HARMFUL = "waste|throw(?: away)?|cut(?: down)?|burn|litter|pollute|destroy|kill|hurt|use too much|leave";

interface Rule {
  code: TargetCode;
  re: RegExp;
  fix: (m: RegExpExecArray) => string | null;
}

const RULES: Rule[] = [
  // TF-NEG: don't should / doesn't must → shouldn't / must not
  {
    code: "TF-NEG",
    re: /\b(?:do|does|did)(?:n't| not)\s+(should|must)\b/gi,
    fix: (m) => (m[1].toLowerCase() === "should" ? "shouldn't" : "must not"),
  },
  // TF-NEG: must don't use → must not use
  {
    code: "TF-NEG",
    re: /\b(should|must)\s+(?:don't|doesn't|didn't|do not|does not)\b/gi,
    fix: (m) => `${m[1]} not`,
  },
  // TF-NEG: you not should → you should not / he not have to → he doesn't have to
  {
    code: "TF-NEG",
    re: /\b(I|you|we|they|he|she|it|people|everyone)\s+not\s+(should|must|have to|has to)\b/gi,
    fix: (m) => {
      const subj = m[1];
      const mod = m[2].toLowerCase();
      if (mod === "should" || mod === "must") return `${subj} ${mod} not`;
      const sing = /^(he|she|it|everyone)$/i.test(subj);
      return `${subj} ${sing ? "doesn't" : "don't"} have to`;
    },
  },
  // TF-NEG: haven't to / hasn't to → don't / doesn't have to
  {
    code: "TF-NEG",
    re: /\b(haven't|hasn't|have not|has not)\s+to\b/gi,
    fix: (m) => (/^has/i.test(m[1]) ? "doesn't have to" : "don't have to"),
  },
  // TF-MODAL: will must → will have to, can should → should
  {
    code: "TF-MODAL",
    re: /\b(will|can|could|would|may|might)\s+(must|should)\b/gi,
    fix: (m) => (m[2].toLowerCase() === "must" ? `${m[1]} have to` : m[2]),
  },
  {
    code: "TF-MODAL",
    re: /\b(must|should)\s+(must|should|can|will)\b/gi,
    fix: (m) => m[1],
  },
  // TF-MEANING: don't have to waste → must not waste
  {
    code: "TF-MEANING",
    re: new RegExp(`\\b(?:don't|doesn't|do not|does not)\\s+have\\s+to\\s+(${HARMFUL})\\b`, "gi"),
    fix: (m) => `must not ${m[1]}`,
  },
  // TF-MEANING: must not worry → don't have to worry
  {
    code: "TF-MEANING",
    re: /\b(?:must not|mustn't)\s+(worry|be worried|hurry|be afraid)\b/gi,
    fix: (m) => `don't have to ${m[1]}`,
  },
  // TF-AGREE
  {
    code: "TF-AGREE",
    re: new RegExp(`\\b(${SING_SUBJ})\\s+have\\s+to\\b`, "gi"),
    fix: (m) => `${m[1]} has to`,
  },
  {
    code: "TF-AGREE",
    re: new RegExp(`\\b(${SING_SUBJ})\\s+(?:don't|do not)\\s+have\\s+to\\b`, "gi"),
    fix: (m) => `${m[1]} doesn't have to`,
  },
  {
    code: "TF-AGREE",
    re: new RegExp(`\\b(${PLUR_SUBJ})\\s+has\\s+to\\b`, "gi"),
    fix: (m) => (/^(this|his|its|was)$/i.test(m[1]) ? null : `${m[1]} have to`),
  },
  {
    code: "TF-AGREE",
    re: new RegExp(`\\b(${PLUR_SUBJ})\\s+(?:doesn't|does not)\\s+have\\s+to\\b`, "gi"),
    fix: (m) => `${m[1]} don't have to`,
  },
  {
    code: "TF-AGREE",
    re: /\b(doesn't|does not|don't|do not|didn't|did not)\s+(has|had)\s+to\b/gi,
    fix: (m) => `${m[1]} have to`,
  },
  // TF-VERB: should to go / must not to waste
  {
    code: "TF-VERB",
    re: new RegExp(`\\b(${MODAL_RE})(\\s+not)?\\s+to\\s+([a-z]+)\\b`, "gi"),
    fix: (m) => `${m[1]}${m[2] ?? ""} ${TO_BASE[m[3].toLowerCase()] ?? m[3]}`,
  },
  // TF-VERB: should uses / must planting
  {
    code: "TF-VERB",
    re: new RegExp(`\\b(${MODAL_RE})(\\s+not)?\\s+([a-z]+)\\b`, "gi"),
    fix: (m) => {
      const w = m[3].toLowerCase();
      if (w === "be" || w === "have" || isBaseVerb(w)) return null;
      const base = TO_BASE[w];
      return base && base !== "be" ? `${m[1]}${m[2] ?? ""} ${base}` : null;
    },
  },
  // TF-VERB: have to turning / has to uses
  {
    code: "TF-VERB",
    re: /\b(have|has|had)\s+to\s+([a-z]+)\b/gi,
    fix: (m) => {
      const w = m[2].toLowerCase();
      if (isBaseVerb(w) || w === "be") return null;
      const base = TO_BASE[w];
      return base && base !== "be" && base !== "have" ? `${m[1]} to ${base}` : null;
    },
  },
];

const CODE_PRIORITY: TargetCode[] = ["TF-NEG", "TF-MODAL", "TF-MEANING", "TF-AGREE", "TF-VERB"];

export function detectTargetErrors(text: string): TargetError[] {
  const cands = detectRaw(text);
  const sorted = [...cands].sort(
    (a, b) => a.start - b.start || CODE_PRIORITY.indexOf(a.code) - CODE_PRIORITY.indexOf(b.code),
  );
  const clusters: TargetError[][] = [];
  let end = -1;
  for (const c of sorted) {
    if (clusters.length && c.start < end) {
      clusters[clusters.length - 1].push(c);
      end = Math.max(end, c.end);
    } else {
      clusters.push([c]);
      end = c.end;
    }
  }
  const out: TargetError[] = [];
  for (const cl of clusters) {
    if (cl.length === 1) {
      out.push(cl[0]);
      continue;
    }
    // 겹치는 오류(예: "she have to planting")는 하나로 합쳐 모두 고친 형태를 교정문으로 씁니다.
    const start = cl[0].start;
    const stop = Math.max(...cl.map((c) => c.end));
    const original = text.slice(start, stop);
    out.push({ ...cl[0], start, end: stop, original, correction: correctTargetForms(original) });
  }
  return out.filter((k) => k.original.toLowerCase() !== k.correction.toLowerCase());
}

function detectRaw(text: string): TargetError[] {
  const cands: TargetError[] = [];
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.re.exec(text))) {
      const fixed = rule.fix(m);
      if (fixed && fixed.toLowerCase() !== m[0].toLowerCase()) {
        cands.push({
          code: rule.code,
          start: m.index,
          end: m.index + m[0].length,
          original: m[0],
          correction: keepCase(m[0], fixed),
          source: "rule",
        });
      }
      if (m[0].length === 0) rule.re.lastIndex++;
    }
  }
  return cands;
}

/** 문자열 안의 target form 오류를 모두 고친 결과 (Recast 문장 만들기 등에 사용) */
export function correctTargetForms(s: string): string {
  let cur = s;
  for (let i = 0; i < 5; i++) {
    const cands = detectRaw(cur).sort(
      (a, b) => CODE_PRIORITY.indexOf(a.code) - CODE_PRIORITY.indexOf(b.code) || a.start - b.start,
    );
    if (!cands.length) break;
    const chosen: TargetError[] = [];
    for (const c of cands) if (!chosen.some((k) => c.start < k.end && k.start < c.end)) chosen.push(c);
    chosen.sort((a, b) => b.start - a.start);
    for (const c of chosen) cur = cur.slice(0, c.start) + c.correction + cur.slice(c.end);
  }
  return cur;
}

/** should / must / have to 사용 횟수 */
export function countModalUses(text: string): number {
  return (text.match(/\b(should|shouldn't|must|mustn't|have to|has to|had to)\b/gi) ?? []).length;
}

export function hasTargetModal(text: string): boolean {
  return countModalUses(text) > 0;
}

/* ------------------------------ Hole (한국어) ------------------------------ */

const PARTICLES = ["으로", "에서", "에게", "하다", "해요", "합니다", "을", "를", "이", "가", "은", "는", "에", "로", "와", "과", "도", "의"];

function glossLookup(word: string): string | null {
  if (KOREAN_GLOSSARY[word]) return KOREAN_GLOSSARY[word];
  for (const p of PARTICLES) {
    if (word.length > p.length && word.endsWith(p)) {
      const stem = word.slice(0, -p.length);
      if (KOREAN_GLOSSARY[stem]) return KOREAN_GLOSSARY[stem];
      if (KOREAN_GLOSSARY[stem + "다"]) return KOREAN_GLOSSARY[stem + "다"];
    }
  }
  return null;
}

const PHRASES: Record<string, string> = {
  "나무 심다": "plant trees",
  "나무를 심다": "plant trees",
  "나무를 심어요": "plant trees",
  "쓰레기 버리다": "throw away trash",
  "쓰레기를 버리다": "throw away trash",
  "불을 끄다": "turn off the lights",
  "전기를 아끼다": "save electricity",
};

export function translateKorean(chunk: string): string | null {
  const norm = chunk.trim().replace(/\s+/g, " ");
  if (PHRASES[norm]) return PHRASES[norm];
  const whole = glossLookup(norm.replace(/\s/g, ""));
  if (whole) return whole;
  const parts = norm.split(" ").map(glossLookup);
  if (parts.every(Boolean)) {
    // 한국어는 목적어-동사 순서이므로 영어로는 뒤집어 줍니다.
    return parts.length === 2 ? `${parts[1]} ${parts[0]}` : parts.join(" ");
  }
  return null;
}

export function detectHoles(text: string): Hole[] {
  const out: Hole[] = [];
  const re = /[가-힣]+(?:[ \t]+[가-힣]+)*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out.push({ start: m.index, end: m.index + m[0].length, korean: m[0], english: translateKorean(m[0]) });
  }
  return out;
}

export function hasHangul(text: string): boolean {
  return /[가-힣]/.test(text);
}
