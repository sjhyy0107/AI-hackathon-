/**
 * 문장 비교용 키 — 대소문자·띄어쓰기·문장부호 차이는 같은 문장으로 봅니다.
 * 학생이 문장을 그대로 두고 다시 제출해 힌트를 넘기는 것을 막을 때 씁니다. (클라이언트·서버 공용)
 */
export function sentenceKey(s: string): string {
  return s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[‘’`´]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .trim();
}

/** 두 문자열 사이의 글자 편집 거리 (Levenshtein) */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}
