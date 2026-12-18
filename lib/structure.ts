import { CLIMATE_KEYWORDS, CORE_VOCAB, STRUCTURE_PATTERNS as P, type StructureItemId } from "./ellis-config";
import { splitSentences } from "./errors";
import type { StructureChecks, StructureResult } from "./types";

export const STRUCTURE_IDS: StructureItemId[] = ["intro", "body1", "body2", "conclusion", "topic", "flow"];

interface Sent {
  text: string;
  paragraph: number;
}

function sentencesWithParagraphs(text: string): Sent[] {
  const out: Sent[] = [];
  text.split(/\n/).forEach((line, p) => {
    for (const s of splitSentences(line)) out.push({ text: s.text, paragraph: p });
  });
  return out;
}

function words(s: string) {
  return (s.match(/[A-Za-z가-힣0-9']+/g) ?? []).length;
}

function kwRegex(kw: string) {
  const esc = kw.replace(/\s+/g, "\\s+");
  const extra = kw.endsWith("e") ? `|${kw.slice(0, -1)}ing` : "";
  return new RegExp(`\\b(?:${esc}(?:s|es|d|ed|ing)?${extra})\\b`, "i");
}

export function findKeywords(text: string, list: string[]): string[] {
  const found = new Set<string>();
  for (const kw of list) if (kwRegex(kw).test(text)) found.add(kw);
  // "carbon dioxide"가 있으면 "carbon"은 중복으로 세지 않습니다.
  for (const kw of [...found]) for (const other of found) if (other !== kw && other.includes(kw)) found.delete(kw);
  return [...found];
}

export function coreVocabUsed(text: string): string[] {
  return findKeywords(text, CORE_VOCAB);
}

/** 규칙 기반 글 구조 점검 (Introduction / Body1 / Body2 / Conclusion / 주제 / 흐름) */
export function checkStructure(text: string): StructureResult {
  const sents = sentencesWithParagraphs(text);
  const isAdvice = (s: string) => P.advice.test(s);
  const isClosing = (s: string) => P.closing.test(s);
  const firstAdvice = sents.findIndex((s) => isAdvice(s.text));

  // Introduction: 첫 조언 이전(최대 6문장, "Dear …, Hello!" 같은 인사말 포함)에 자기소개 + 편지를 쓴 이유
  const introZone = sents.slice(0, firstAdvice === -1 ? 6 : Math.min(6, firstAdvice));
  const introText = introZone.map((s) => s.text).join(" ");
  const intro = P.selfIntro.test(introText) && P.reason.test(introText);

  // Body: 조언 단위(unit)와 근거
  interface U {
    reasoned: boolean;
    paragraph: number;
  }
  const units: U[] = [];
  const closingStart = (() => {
    // 끝에서부터 이어지는 마무리 문장들
    let i = sents.length;
    while (i > 0 && isClosing(sents[i - 1].text) && !isAdvice(sents[i - 1].text)) i--;
    return i;
  })();
  if (firstAdvice >= 0) {
    for (let i = firstAdvice; i < closingStart; i++) {
      const s = sents[i];
      const cur = units[units.length - 1];
      if (isAdvice(s.text)) {
        P.connector.lastIndex = 0;
        const startsWithConnector = /^\s*(first|firstly|second|secondly|third|also|finally|lastly|in addition|besides|moreover|next|another|and also)\b/i.test(
          s.text,
        );
        const newUnit = !cur || cur.reasoned || startsWithConnector || s.paragraph !== cur.paragraph;
        if (newUnit) units.push({ reasoned: P.reasonMarker.test(s.text), paragraph: s.paragraph });
        else if (P.reasonMarker.test(s.text)) cur.reasoned = true;
      } else if (cur && words(s.text) >= 3) {
        cur.reasoned = true;
      }
    }
  }
  const reasonedCount = units.filter((u) => u.reasoned).length;
  const body1 = units.length >= 1 && reasonedCount >= 1;
  const body2 = units.length >= 2 && reasonedCount >= 2;

  // Conclusion: 마지막 2문장에 마무리 인사 / 마지막 말
  const last = sents.slice(-2).map((s) => s.text).join(" ");
  const conclusion = sents.length >= 2 && isClosing(last);

  const climateKeywords = findKeywords(text, CLIMATE_KEYWORDS);
  const topic = climateKeywords.length >= 2;

  const connectors = (text.match(P.connector) ?? []).map((c) => c.toLowerCase());
  const flow = connectors.length >= 2;

  const checks: StructureChecks = { intro, body1, body2, conclusion, topic, flow };
  return {
    checks,
    adviceCount: units.length,
    reasonedCount,
    climateKeywords,
    connectors,
    source: "rule",
  };
}

export function structureAllOk(checks: StructureChecks): boolean {
  return STRUCTURE_IDS.every((id) => checks[id]);
}

export function failingItems(checks: StructureChecks): StructureItemId[] {
  return STRUCTURE_IDS.filter((id) => !checks[id]);
}
