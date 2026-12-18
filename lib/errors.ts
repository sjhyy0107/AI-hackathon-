import type { OtherErrorCode as ErrorCode } from "./ellis-config";
import type { OtherError as DetectedError } from "./types";

/**
 * 교사 참고용 '기타 문법 오류' 규칙 탐지기.
 * target form(should / must / have to)은 lib/target-forms.ts에서 따로 다루며, 이 결과는 학생 문법 피드백 대상이 아닙니다.
 */

export interface SentenceRange {
  start: number;
  end: number;
  text: string;
}

export function splitSentences(text: string): SentenceRange[] {
  const out: SentenceRange[] = [];
  const re = /[^.!?\n]+(?:[.!?]+|(?=\n)|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const start = m.index + lead;
    out.push({ start, end: start + trimmed.length, text: trimmed });
  }
  return out;
}

export function sentenceIndexAt(sentences: SentenceRange[], pos: number): number {
  const i = sentences.findIndex((s) => pos >= s.start && pos < s.end);
  if (i >= 0) return i;
  const after = sentences.findIndex((s) => s.start > pos);
  return after > 0 ? after - 1 : Math.max(0, sentences.length - 1);
}

function matchCase(original: string, correction: string): string {
  if (original && original[0] === original[0].toUpperCase() && original[0] !== original[0].toLowerCase()) {
    return correction.charAt(0).toUpperCase() + correction.slice(1);
  }
  return correction;
}

const SPELLING: Record<string, string> = {
  enviroment: "environment", envirnment: "environment", polution: "pollution", pollusion: "pollution",
  goverment: "government", recieve: "receive", becuase: "because", beacause: "because", becase: "because",
  alot: "a lot", temprature: "temperature", temperture: "temperature", wich: "which", definately: "definitely",
  untill: "until", beleive: "believe", tommorow: "tomorrow", tomorow: "tomorrow", importent: "important",
  diffrent: "different", problum: "problem", recyle: "recycle", recylce: "recycle", plastik: "plastic",
  energe: "energy", elecricity: "electricity", electricty: "electricity", emmision: "emission",
  emision: "emission", globel: "global", warmming: "warming", whether: "whether", futur: "future",
  peaple: "people", poeple: "people", becomeing: "becoming", heared: "heard", realy: "really",
  sience: "science", carbone: "carbon", plannet: "planet", wether: "weather", disapear: "disappear",
  dissapear: "disappear", nessesary: "necessary", necesary: "necessary", sould: "should",
};

const PLURAL_SUBJECTS = "people|we|they|students|many people|trees|cars|countries|factories|animals|humans|scientists";
const SINGULAR_SUBJECTS =
  "it|he|she|climate change|the earth|earth|the government|everyone|everybody|the world|global warming|my school|our school|the planet|the temperature";

const TO_PLURAL_VERB: Record<string, string> = { is: "are", was: "were", has: "have", does: "do", "doesn't": "don't" };
const TO_SINGULAR_VERB: Record<string, string> = { are: "is", were: "was", have: "has", do: "does", "don't": "doesn't" };
const BARE_VERBS =
  "make|cause|need|want|help|become|get|use|go|affect|destroy|melt|produce|think|say|change|give|take|work|live|try|grow|come|look|mean|show|keep";

function thirdPerson(v: string): string {
  const lower = v.toLowerCase();
  if (lower === "go") return "goes";
  if (/(s|sh|ch|x|z|o)$/.test(lower)) return lower + "es";
  if (/[^aeiou]y$/.test(lower)) return lower.slice(0, -1) + "ies";
  return lower + "s";
}

const MODAL = "can|could|will|would|may|might";
const NON_BASE_TO_BASE: Record<string, string> = {
  reduces: "reduce", reducing: "reduce", uses: "use", using: "use", saves: "save", saving: "save",
  protects: "protect", protecting: "protect", helps: "help", helping: "help", makes: "make", making: "make",
  causes: "cause", causing: "cause", recycling: "recycle", recycles: "recycle", planting: "plant", plants: "plant",
  turns: "turn", turning: "turn", buys: "buy", buying: "buy", walks: "walk", walking: "walk", takes: "take",
  taking: "take", stops: "stop", stopping: "stop", changes: "change", changing: "change", goes: "go",
  going: "go", becomes: "become", becoming: "become", saved: "save", reduced: "reduce", used: "use",
};

const PAST: Record<string, string> = {
  is: "was", are: "were", go: "went", make: "made", see: "saw", become: "became", do: "did",
  have: "had", has: "had", start: "started", use: "used", plant: "planted", visit: "visited",
  get: "got", feel: "felt", learn: "learned", watch: "watched", read: "read", think: "thought",
};

const PLURALS: Record<string, string> = {
  tree: "trees", person: "people", country: "countries", animal: "animals", problem: "problems",
  way: "ways", car: "cars", thing: "things", student: "students", factory: "factories", city: "cities",
  child: "children", plant: "plants", idea: "ideas", reason: "reasons", bottle: "bottles", bag: "bags",
  light: "lights", resource: "resources", disaster: "disasters", family: "families", product: "products",
  company: "companies", school: "schools", friend: "friends", bus: "buses", house: "houses",
  forest: "forests", glacier: "glaciers", island: "islands", effect: "effects", solution: "solutions",
  habit: "habits", cup: "cups", species: "species", year: "years", degree: "degrees",
};

const COMPARATIVES = "hotter|bigger|worse|better|warmer|colder|higher|faster|easier|cleaner|stronger|safer|larger|greater|smaller|dirtier|healthier";

const PREP_FIXES: [RegExp, (m: RegExpExecArray) => string][] = [
  [/\bdepends? of\b/gi, (m) => m[0].replace(/of$/i, "on")],
  [/\binterested about\b/gi, () => "interested in"],
  [/\bresponsible of\b/gi, () => "responsible for"],
  [/\bdifferent with\b/gi, () => "different from"],
  [/\bdiscuss about\b/gi, () => "discuss"],
  [/\bon (19|20)(\d{2})\b/gi, (m) => `in ${m[1]}${m[2]}`],
  [/\bat the (morning|afternoon|evening)\b/gi, (m) => `in the ${m[1]}`],
];

interface Candidate {
  code: ErrorCode;
  start: number;
  end: number;
  correction: string;
}

function addRegex(
  out: Candidate[],
  text: string,
  re: RegExp,
  code: ErrorCode,
  fix: (m: RegExpExecArray) => { start: number; end: number; correction: string } | null,
) {
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const r = fix(m);
    if (r) out.push({ code, ...r });
    if (m[0].length === 0) re.lastIndex++;
  }
}

export function detectErrors(text: string): DetectedError[] {
  const c: Candidate[] = [];
  const whole = (m: RegExpExecArray, correction: string) => ({
    start: m.index,
    end: m.index + m[0].length,
    correction: matchCase(m[0], correction),
  });

  // 철자 (SP)
  addRegex(c, text, /\b[A-Za-z]+\b/g, "SP", (m) => {
    const fix = SPELLING[m[0].toLowerCase()];
    return fix && fix !== m[0].toLowerCase() ? whole(m, fix) : null;
  });

  // 주어-동사 수일치 (SV)
  addRegex(c, text, new RegExp(`\\b(${PLURAL_SUBJECTS})\\s+(is|was|has|does|doesn't)\\b`, "gi"), "SV", (m) =>
    whole(m, `${m[1]} ${TO_PLURAL_VERB[m[2].toLowerCase()]}`),
  );
  addRegex(c, text, new RegExp(`\\b(${SINGULAR_SUBJECTS})\\s+(are|were|have|do|don't)\\b`, "gi"), "SV", (m) =>
    whole(m, `${m[1]} ${TO_SINGULAR_VERB[m[2].toLowerCase()]}`),
  );
  addRegex(c, text, new RegExp(`\\b(${SINGULAR_SUBJECTS})\\s+(${BARE_VERBS})\\b`, "gi"), "SV", (m) =>
    whole(m, `${m[1]} ${thirdPerson(m[2])}`),
  );
  addRegex(c, text, /\bthere is (?=(many|a lot of|lots of|several|\d+|some \w+s)\b)/gi, "SV", (m) => ({
    start: m.index,
    end: m.index + "there is".length,
    correction: matchCase(m[0], "there are"),
  }));

  // 동사 형태 (VF): 조동사 + to / 조동사 + 비원형
  addRegex(c, text, new RegExp(`\\b(${MODAL})\\s+to\\s+([a-z]+)\\b`, "gi"), "VF", (m) => whole(m, `${m[1]} ${m[2]}`));
  addRegex(c, text, new RegExp(`\\b(${MODAL})\\s+([a-z]+)\\b`, "gi"), "VF", (m) => {
    const base = NON_BASE_TO_BASE[m[2].toLowerCase()];
    return base ? whole(m, `${m[1]} ${base}`) : null;
  });

  // 시제 (VT): 과거 시간 표현 + (주어 0~2단어) + 현재형 동사
  addRegex(
    c,
    text,
    new RegExp(
      `\\b(?:yesterday|last (?:year|week|month|summer|winter|weekend)|in the past|\\d+ years ago),?\\s+(?:[a-z]+\\s+){0,2}?(${Object.keys(PAST).join("|")})\\b`,
      "gid",
    ),
    "VT",
    (m) => {
      const idx = (m as RegExpExecArray & { indices: [number, number][] }).indices[1];
      return { start: idx[0], end: idx[1], correction: PAST[m[1].toLowerCase()] };
    },
  );

  // 관사 (ART)
  addRegex(c, text, /\b(a)\s+([aeiou][a-z]*)\b/gi, "ART", (m) =>
    /^(uni|use|usu|one|once|eu|ur)/i.test(m[2]) ? null : whole(m, `an ${m[2]}`),
  );
  addRegex(c, text, /\b(an)\s+([bcdfgjklmnpqrstvwxyz][a-z]*)\b/gi, "ART", (m) =>
    /^(hour|honest|honor|heir)/i.test(m[2]) ? null : whole(m, `a ${m[2]}`),
  );

  // 단수/복수 (PL)
  addRegex(
    c,
    text,
    /\b(many|a lot of|lots of|several|these|those|two|three|four|five|various|one of the|some of the)\s+([a-z]+)\b/gi,
    "PL",
    (m) => {
      const plural = PLURALS[m[2].toLowerCase()];
      return plural && plural !== m[2].toLowerCase() ? whole(m, `${m[1]} ${plural}`) : null;
    },
  );

  // 어형: 이중 비교급 (WF)
  addRegex(c, text, new RegExp(`\\bmore\\s+(${COMPARATIVES})\\b`, "gi"), "WF", (m) => whole(m, m[1]));

  // 전치사 (PREP)
  for (const [re, fix] of PREP_FIXES) addRegex(c, text, re, "PREP", (m) => whole(m, fix(m)));

  // 대문자 (CAP)
  addRegex(c, text, /(?<![A-Za-z'])i(?=('m|'ve|'ll|'d)?\b)(?![A-Za-z])/g, "CAP", (m) => ({
    start: m.index,
    end: m.index + 1,
    correction: "I",
  }));
  for (const s of splitSentences(text)) {
    const wm = /^[a-z][A-Za-z']*/.exec(s.text);
    if (wm && wm[0] !== "i") {
      c.push({ code: "CAP", start: s.start, end: s.start + wm[0].length, correction: wm[0][0].toUpperCase() + wm[0].slice(1) });
    }
  }

  // 문장부호 (PUNC): 문단 끝에 마침표 없음
  let offset = 0;
  for (const line of text.split("\n")) {
    const trimmed = line.trimEnd();
    if (trimmed.trim() && !/[.!?"')]$/.test(trimmed)) {
      const wm = /[A-Za-z0-9']+$/.exec(trimmed);
      if (wm) {
        c.push({ code: "PUNC", start: offset + wm.index, end: offset + trimmed.length, correction: `${wm[0]}.` });
      }
    }
    offset += line.length + 1;
  }

  return finalize(text, c);
}

const CODE_PRIORITY: ErrorCode[] = ["SP", "SV", "VF", "VT", "ART", "PL", "WF", "PREP", "CAP", "PUNC"];

function finalize(text: string, cands: Candidate[]): DetectedError[] {
  const sorted = [...cands].sort(
    (a, b) => a.start - b.start || CODE_PRIORITY.indexOf(a.code) - CODE_PRIORITY.indexOf(b.code),
  );
  const kept: Candidate[] = [];
  for (const cand of sorted) {
    const original = text.slice(cand.start, cand.end);
    if (original === cand.correction) continue;
    if (kept.some((k) => cand.start < k.end && k.start < cand.end)) continue;
    kept.push(cand);
  }
  const sentences = splitSentences(text);
  return kept.map((k) => ({
    code: k.code,
    start: k.start,
    end: k.end,
    original: text.slice(k.start, k.end),
    correction: k.correction,
    sentenceIndex: sentenceIndexAt(sentences, k.start),
  }));
}

export function countWords(text: string): number {
  return (text.match(/[A-Za-z0-9']+/g) ?? []).length;
}
