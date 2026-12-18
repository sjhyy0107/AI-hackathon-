/**
 * Ellis 설정 파일 — 피드백 유형·힌트 사다리·루브릭·target form·집단 기준을 모두 여기서 수정합니다.
 * (수업 설계: 중학교 2학년 영어 글쓰기 수행평가 4차시)
 */

export type GroupId = "A" | "B" | "C";
export type Lang = "ko" | "en" | "bilingual";

/* ------------------------------------------------------------------ */
/* 1. 교정 피드백 유형 (Paralinguistic, Explicit correction은 앱 특성상 제외) */
/* ------------------------------------------------------------------ */
export const FEEDBACK_TYPES = {
  clarification: {
    label: "Clarification request",
    ko: "명료화 요청",
    explicitness: 1,
    description: "이해나 형식에 문제가 있음을 알리고 다시 말해 보도록 요청합니다. (T: Pardon? / Say it again, please?)",
  },
  repetition: {
    label: "Repetition",
    ko: "반복",
    explicitness: 2,
    description: "오류 부분을 그대로 되짚어 강조합니다. 앱에서는 강조 표시 + 물음표로 보여 줍니다. (T: I look?)",
  },
  elicitation: {
    label: "Elicitation",
    ko: "유도",
    explicitness: 3,
    description: "정답을 주지 않고 학생이 바른 형태를 스스로 끌어내도록 질문합니다. (T: How do we say look if it happened yesterday?)",
  },
  metalinguistic: {
    label: "Metalinguistic feedback",
    ko: "메타언어적 피드백",
    explicitness: 4,
    description: "정답 없이 오류의 성격(문법 규칙)을 설명합니다. (T: No, not look. Use past tense.)",
  },
  recast: {
    label: "Recast",
    ko: "고쳐 말하기",
    explicitness: 5,
    description: "오류 문장을 바른 형태로 재구성해 보여 줍니다. Recast는 알아차림(noticing)이 약하므로 반드시 학생이 직접 고쳐 쓰게 합니다.",
  },
  translation: {
    label: "Translation",
    ko: "번역",
    explicitness: 5,
    description: "학생이 한국어(L1)로 쓴 어휘 공백(hole)에 영어(L2) 표현을 제시합니다. 한국어 단어를 섞어 쓴 경우에만 사용합니다.",
  },
} as const;
export type FeedbackTypeId = keyof typeof FEEDBACK_TYPES;
export const REMOVED_FEEDBACK_TYPES = ["Paralinguistic signal", "Explicit correction"];

/* ------------------------------------------------------------------ */
/* 2. 수준별 집단과 단계별 힌트 사다리 (암시적 → 명시적)                    */
/*    학생에게는 집단/수준 이름이 절대 노출되지 않습니다.                   */
/* ------------------------------------------------------------------ */
export interface GroupPolicy {
  id: GroupId;
  name: string;
  ko: string;
  language: Lang;
  /** target form 오류용 힌트 사다리 (학생이 고쳐 쓰기를 시도할 때마다 다음 단계 공개) */
  ladder: FeedbackTypeId[];
  /** 한국어로 쓴 어휘 공백(hole)용 사다리 — Translation은 여기에서만 사용 */
  holeLadder: FeedbackTypeId[];
}

export const GROUPS: Record<GroupId, GroupPolicy> = {
  A: {
    id: "A",
    name: "Advanced",
    ko: "상",
    language: "en",
    ladder: ["clarification", "repetition", "elicitation", "metalinguistic", "recast"],
    holeLadder: ["clarification", "translation"],
  },
  B: {
    id: "B",
    name: "Intermediate",
    ko: "중",
    language: "bilingual",
    ladder: ["repetition", "elicitation", "metalinguistic", "recast"],
    holeLadder: ["translation"],
  },
  C: {
    id: "C",
    name: "Beginner",
    ko: "하",
    language: "ko",
    ladder: ["elicitation", "metalinguistic", "recast"],
    holeLadder: ["translation"],
  },
};
export const GROUP_ORDER: GroupId[] = ["A", "B", "C"];

/* ------------------------------------------------------------------ */
/* 3. Uptake (학생의 수정 응답 분류)                                     */
/*    student: 학생 화면용 쉬운 말 (학생 화면에는 피드백 유형·uptake 용어를 쓰지 않음) */
/* ------------------------------------------------------------------ */
export const UPTAKE = {
  no_uptake: { label: "No uptake", ko: "수정 없음", student: "아직 그대로예요", description: "피드백 후에도 오류 부분을 바꾸지 않았습니다." },
  partial_repair: { label: "Partial repair", ko: "부분 수정", student: "조금 고쳤어요", description: "고치려고 바꿨지만 target form 오류가 남아 있습니다." },
  repetition: { label: "Repetition", ko: "반복(정답 옮겨 쓰기)", student: "보여 준 문장을 보고 고쳤어요", description: "Recast/Translation으로 제시된 바른 형태를 보고 그대로 옮겨 써서 고쳤습니다." },
  full_repair: { label: "Full repair", ko: "완전 수정(스스로)", student: "스스로 고쳤어요 💪", description: "바른 형태가 제시되기 전 단계의 힌트만으로 스스로 완전히 고쳤습니다." },
} as const;
export type UptakeId = keyof typeof UPTAKE;

/**
 * ⚡ 힌트 빠르게 넘김 (교사 화면에만 표시)
 * 명시적 힌트(Recast, 빈칸 어휘는 Translation) 바로 앞의 시도가 minStreak번 연속으로
 * '힌트가 열린 뒤 fastSeconds초 안에' + '직전 문장과 maxChange글자 이하만 다르게'(대소문자·띄어쓰기·문장부호 제외) 제출됐다면 표시합니다.
 */
export const HINT_RUSH = {
  fastSeconds: 15,
  maxChange: 3,
  minStreak: 2,
};

/* ------------------------------------------------------------------ */
/* 4. Target form (문법 피드백 대상 — focused)                           */
/* ------------------------------------------------------------------ */
export const TARGET_FORMS = {
  "TF-VERB": {
    label: "조동사 뒤 동사원형",
    en: "Base verb after should / must / have to",
    ruleKo: "should, must, have to 뒤에는 to나 -s, -ing, -ed가 붙지 않은 동사원형을 써요.",
    ruleEn: "After should, must and have to, use the base form of the verb (no to, -s, -ing or -ed).",
    elicitKo: "should / must / have to 바로 뒤의 동사는 어떤 모양이어야 할까요?",
    elicitEn: "What form of the verb comes right after should / must / have to?",
  },
  "TF-AGREE": {
    label: "have to의 수일치",
    en: "have to / has to agreement",
    ruleKo: "주어가 he, she, it, everyone, my mom처럼 3인칭 단수이면 has to / doesn't have to를 써요.",
    ruleEn: "With a third-person singular subject (he, she, it, everyone...), use has to / doesn't have to.",
    elicitKo: "주어가 한 사람(3인칭 단수)일 때 have to는 어떻게 바뀔까요?",
    elicitEn: "How does have to change when the subject is he, she or everyone?",
  },
  "TF-NEG": {
    label: "부정형 만들기",
    en: "Negative forms",
    ruleKo: "should와 must의 부정은 바로 뒤에 not을 붙여요(shouldn't, must not). have to의 부정은 don't/doesn't have to예요.",
    ruleEn: "Make should/must negative with not right after them (shouldn't, must not). Make have to negative with don't/doesn't.",
    elicitKo: "should나 must를 부정할 때 not은 어디에 들어갈까요?",
    elicitEn: "Where does not go when you make should or must negative?",
  },
  "TF-MEANING": {
    label: "must not ↔ don't have to 의미 구분",
    en: "must not vs. don't have to",
    ruleKo: "must not은 '~하면 안 된다(금지)', don't have to는 '~할 필요가 없다(불필요)'라는 뜻이에요.",
    ruleEn: "must not = it is not allowed (prohibition). don't have to = it is not necessary.",
    elicitKo: "여기서 하고 싶은 말은 '~하면 안 된다'일까요, '~할 필요가 없다'일까요?",
    elicitEn: "Do you mean 'it is not allowed' or 'it is not necessary' here?",
  },
  "TF-MODAL": {
    label: "조동사 겹쳐 쓰기",
    en: "Two modals together",
    ruleKo: "조동사는 두 개를 겹쳐 쓸 수 없어요. 미래의 의무는 will have to로 써요.",
    ruleEn: "Don't put two modals together. For future obligation, use will have to.",
    elicitKo: "조동사 두 개가 나란히 있어요. 하나만 남기거나 다른 표현으로 바꾸려면?",
    elicitEn: "There are two modals together. How can you fix that?",
  },
} as const;
export type TargetCode = keyof typeof TARGET_FORMS;

/* ------------------------------------------------------------------ */
/* 5. 루브릭 (4영역 × 5점 = 20점)과 절대 기준 집단                          */
/* ------------------------------------------------------------------ */
export const RUBRIC = {
  task: { label: "과제 수행", description: "조언 2개와 각각의 근거를 제시했는가" },
  structure: { label: "글의 구조", description: "Introduction-Body1-Body2-Conclusion 구조와 흐름" },
  grammar: { label: "문법 (target form)", description: "should / must / have to를 정확하게 사용했는가" },
  vocab: { label: "어휘·철자", description: "2차시 핵심 어휘 활용과 철자 정확성" },
} as const;
export type RubricKey = keyof typeof RUBRIC;
export const RUBRIC_KEYS = Object.keys(RUBRIC) as RubricKey[];
export const RUBRIC_MAX = 5;

/** 점수가 min 이상이면 해당 집단 (위에서부터 검사) */
export const GROUP_BANDS: { group: GroupId; min: number }[] = [
  { group: "A", min: 16 },
  { group: "B", min: 10 },
  { group: "C", min: 0 },
];

/** 다음 과제 재그룹: 새 초고 루브릭(20점) + 이전 과제 이력(20점 환산) */
export const REGROUP = {
  rubricWeight: 0.7,
  historyWeight: 0.3,
  successWeight: 0.5,
  independenceWeight: 0.5,
  window: 2,
};

/** 4차시 이질 모둠 인원 */
export const TEAM_SIZE = 4;

/* ------------------------------------------------------------------ */
/* 6. 글의 구조 피드백 (질문 → 체크리스트 → 위치·문장 틀)                   */
/* ------------------------------------------------------------------ */
export const STRUCTURE_STAGES = [
  { stage: 1, ko: "생각해 보기 질문", en: "Think about it" },
  { stage: 2, ko: "구조 체크리스트", en: "Structure checklist" },
  { stage: 3, ko: "위치와 문장 틀 예시", en: "Where to write + sentence frames" },
] as const;

export const STRUCTURE_ITEMS = {
  intro: {
    ko: "Introduction: 자기소개와 편지를 쓴 이유 (1~2문장)",
    en: "Introduction: who you are and why you are writing (1-2 sentences)",
    questionKo: "1980년대 사람들은 편지를 쓴 사람이 누구인지, 왜 편지를 썼는지 알 수 있을까요?",
    questionEn: "Will people in the 1980s know who you are and why you are writing to them?",
    whereKo: "편지의 맨 처음",
    whereEn: "At the very beginning of your letter",
    frame: "Hello! My name is ___ and I am from 2026. I am writing this letter because ___.",
  },
  body1: {
    ko: "Body 1: 조언 1과 근거 (2~3문장)",
    en: "Body 1: advice 1 + reason (2-3 sentences)",
    questionKo: "첫 번째 조언은 무엇이고, 왜 그렇게 해야 하는지 이유가 있나요?",
    questionEn: "What is your first piece of advice, and why should they do it?",
    whereKo: "Introduction 다음",
    whereEn: "Right after your introduction",
    frame: "First, you should ___. Because ___, ___.",
  },
  body2: {
    ko: "Body 2: 조언 2와 근거 (2~3문장)",
    en: "Body 2: advice 2 + reason (2-3 sentences)",
    questionKo: "두 번째 조언도 있나요? 그 조언에도 이유를 붙였나요?",
    questionEn: "Do you have a second piece of advice? Did you give a reason for it, too?",
    whereKo: "Body 1 다음, Conclusion 앞",
    whereEn: "After Body 1 and before the conclusion",
    frame: "Second, you must ___. If you ___, ___.",
  },
  conclusion: {
    ko: "Conclusion: 마무리 인사와 마지막으로 하고 싶은 말 (1~2문장)",
    en: "Conclusion: closing words and your final message (1-2 sentences)",
    questionKo: "편지를 어떻게 마무리했나요? 마지막으로 하고 싶은 말이 있나요?",
    questionEn: "How does your letter end? What is your final message?",
    whereKo: "편지의 맨 마지막",
    whereEn: "At the very end of your letter",
    frame: "Thank you for reading my letter. I hope ___. Goodbye from the future!",
  },
  topic: {
    ko: "주제: 기후변화 대응에 관한 내용인가",
    en: "Topic: the letter is about responding to climate change",
    questionKo: "이 편지는 기후변화에 대응하는 방법에 관한 글인가요?",
    questionEn: "Is your letter about how to respond to climate change?",
    whereKo: "Body 1, Body 2의 조언 문장",
    whereEn: "In your advice sentences (Body 1 and 2)",
    frame: "You should ___ to reduce greenhouse gases / save energy / protect the earth.",
  },
  flow: {
    ko: "흐름: 연결어(First, Second, Also...)로 순서 나타내기",
    en: "Flow: use linking words (First, Second, Also...)",
    questionKo: "읽는 사람이 조언의 순서를 쉽게 따라갈 수 있나요?",
    questionEn: "Can the reader easily follow the order of your advice?",
    whereKo: "각 조언 문장의 맨 앞",
    whereEn: "At the start of each piece of advice",
    frame: "First, ___. Second, ___. Also, ___. Finally, ___.",
  },
} as const;
export type StructureItemId = keyof typeof STRUCTURE_ITEMS;

/** 조언은 있지만 근거가 부족할 때 Body 힌트를 이 문구로 바꿉니다 */
export const STRUCTURE_REASON_HINT = {
  questionKo: "조언은 있어요! 그런데 '왜' 그렇게 해야 하는지 이유(근거)도 썼나요?",
  questionEn: "You gave advice! But did you explain WHY they should do it?",
  whereKo: "조언 문장 바로 다음",
  whereEn: "Right after your advice sentence",
  frame: "Because ___, ___. / If you ___, ___. / This will ___.",
};

/** 구조 판정에 쓰는 표현 (규칙 기반) */
export const STRUCTURE_PATTERNS = {
  selfIntro: /\b(my name is|i am|i'm|this is|from (the )?(future|20\d\d|the year))\b/i,
  reason: /\b(because|to tell|to give|to warn|to help|to ask|want to|writing|advice|worried|in danger)\b/i,
  advice: /\b(should|shouldn't|must|mustn't|have to|has to|need to|had better|try to|let's)\b/i,
  reasonMarker:
    /\b(because|so|since|if|then|so that|this will|it will|that will|this can|it can|to (reduce|save|protect|stop|keep|help|make|prevent))\b/i,
  closing:
    /\b(thank|thanks|bye|goodbye|good luck|see you|take care|i hope|sincerely|best wishes|please remember|from your friend|love)\b/i,
  connector: /\b(first|firstly|second|secondly|third|also|finally|lastly|in addition|besides|moreover|next|another)\b/gi,
};

/* ------------------------------------------------------------------ */
/* 7. 어휘 (2차시 핵심 어휘, 주제 관련성, 한국어 → 영어 번역 사전)            */
/* ------------------------------------------------------------------ */
export const CORE_VOCAB = [
  "climate change", "global warming", "greenhouse gas", "carbon dioxide", "carbon", "fossil fuel",
  "renewable energy", "solar power", "electricity", "energy", "public transportation", "recycle",
  "plastic", "pollution", "polluted", "environment", "reduce", "save", "protect", "tree", "trees",
  "temperature", "future", "earth", "waste", "tumbler", "bicycle",
];

export const CLIMATE_KEYWORDS = [
  ...CORE_VOCAB, "climate", "air", "ocean", "sea", "water", "coal", "car", "cars", "bus", "factory",
  "factories", "ice", "hot", "warm", "warmer", "planet", "nature", "animals", "trash", "green",
];

/** 데모 모드 Translation 사전 (AI 모드에서는 AI가 번역) */
export const KOREAN_GLOSSARY: Record<string, string> = {
  쓰레기: "trash", 산소: "oxygen", 탄소: "carbon", 이산화탄소: "carbon dioxide", 재활용: "recycle",
  재활용하다: "recycle", 대중교통: "public transportation", 플라스틱: "plastic", 지구온난화: "global warming",
  온실가스: "greenhouse gas", 전기: "electricity", 나무: "tree", 환경: "environment", 일회용: "disposable",
  에너지: "energy", 아끼다: "save", 절약하다: "save", 버리다: "throw away", 줄이다: "reduce", 심다: "plant",
  자전거: "bicycle", 끄다: "turn off", 오염: "pollution", 미래: "future", 기후: "climate", 텀블러: "tumbler",
  화석연료: "fossil fuel", 태양광: "solar power", 공장: "factory", 바다: "ocean", 북극곰: "polar bear",
  빙하: "glacier", 홍수: "flood", 가뭄: "drought", 보호하다: "protect", 낭비하다: "waste", 지구: "earth",
  물: "water", 공기: "air", 자동차: "car", 날씨: "weather", 동물: "animal", 숲: "forest", 석탄: "coal",
};

/* ------------------------------------------------------------------ */
/* 8. 미니 복습 퀴즈                                                     */
/* ------------------------------------------------------------------ */
export const QUIZ = {
  min: 3,
  max: 5,
  /** 학생 개인 오류로 퀴즈를 채우지 못할 때 쓰는 기본 문항 */
  bank: [
    {
      code: "TF-MEANING" as TargetCode,
      prompt: "You ___ waste water. It is very bad for the earth.",
      options: ["must not", "don't have to"],
      answer: 0,
      explainKo: "'~하면 안 된다(금지)'는 must not을 써요.",
    },
    {
      code: "TF-MEANING" as TargetCode,
      prompt: "It's Sunday. You ___ go to school today.",
      options: ["must not", "don't have to"],
      answer: 1,
      explainKo: "'~할 필요가 없다'는 don't have to를 써요.",
    },
    {
      code: "TF-VERB" as TargetCode,
      prompt: "We should ___ public transportation.",
      options: ["use", "uses", "to use", "using"],
      answer: 0,
      explainKo: "should 뒤에는 동사원형을 써요.",
    },
    {
      code: "TF-AGREE" as TargetCode,
      prompt: "My brother ___ turn off the lights.",
      options: ["have to", "has to", "have"],
      answer: 1,
      explainKo: "3인칭 단수 주어에는 has to를 써요.",
    },
    {
      code: "TF-NEG" as TargetCode,
      prompt: "You ___ cut down so many trees.",
      options: ["shouldn't", "don't should", "should not to"],
      answer: 0,
      explainKo: "should의 부정은 should not(shouldn't)이에요.",
    },
  ],
  structureItem: {
    prompt: "Which sentence fits best in the Conclusion of your letter?",
    options: [
      "Thank you for reading. I hope you protect the earth for us!",
      "First, you should ride a bicycle.",
      "My name is Minji and I am from 2026.",
    ],
    answer: 0,
    explainKo: "Conclusion에는 마무리 인사와 마지막으로 하고 싶은 말이 들어가요.",
  },
};

/* ------------------------------------------------------------------ */
/* 9. 수업 흐름(4차시)과 과제 템플릿                                       */
/* ------------------------------------------------------------------ */
/** 2차시에 배운 편지글 구조 (학생 화면에 안내) */
export const LETTER_STRUCTURE = [
  { part: "Introduction", sentences: "1~2문장", ko: "자기소개, 편지를 쓴 이유" },
  { part: "Body 1", sentences: "2~3문장", ko: "조언 1과 근거" },
  { part: "Body 2", sentences: "2~3문장", ko: "조언 2와 근거" },
  { part: "Conclusion", sentences: "1~2문장", ko: "마무리 인사, 마지막으로 하고 싶은 말" },
];

export const LESSON_PLAN = [
  { lesson: 1, title: "1차시", detail: "기후변화와 SDGs(불평등 감소·기후변화 대응) 도입, 핵심 어휘와 target form(should / must / have to) 학습" },
  { lesson: 2, title: "2차시", detail: "1980년대로 타임머신 여행! 과거 사람들에게 기후변화 대응을 조언하는 편지 초고 작성 → 교사 루브릭 채점 후 A/B/C 집단 구성(학생 비공개)" },
  { lesson: 3, title: "3차시 (Ellis)", detail: "① 글의 구조 피드백 ② target form 문법 단계별 힌트 ③ 교사 순회지도(대시보드) ④ 빨리 끝난 학생 미니 복습 퀴즈, 미완료 학생 숙제" },
  { lesson: 4, title: "4차시", detail: "이질 모둠에서 '피드백 여정' 공유 → 대표 학생 발표" },
];

export const UNIT_TEMPLATES = [
  {
    title: "1980년대로 보내는 편지: 기후변화 대응 조언",
    promptKo:
      "타임머신을 타고 1980년대로 갔어요! 과거 사람들에게 기후변화에 대응하기 위해 무엇을 해야 하는지 조언하는 편지를 써 봅시다. should / must / have to를 사용하세요.",
    promptEn: "Travel back to the 1980s and write a letter giving people advice on how to respond to climate change.",
  },
  {
    title: "2050년의 친구에게 보내는 편지: 기후 불평등을 줄이는 방법",
    promptKo:
      "2050년에 사는 친구에게, 기후변화로 더 큰 피해를 입는 사람들을 돕고 불평등을 줄이기 위해 우리가 해야 할 일을 조언하는 편지를 써 봅시다. (SDG 10 + SDG 13)",
    promptEn: "Write a letter to a friend in 2050 with advice on how to reduce climate inequality.",
  },
];

/* ------------------------------------------------------------------ */
/* 10. AI (Anthropic Claude / Google Gemini)                           */
/*  ANTHROPIC_API_KEY → Claude, 없고 GEMINI_API_KEY → Gemini,           */
/*  둘 다 없으면 규칙 기반 데모 모드                                      */
/* ------------------------------------------------------------------ */
export const AI = {
  /** AI 응답을 기다리는 최대 시간(ms). 넘기면 규칙 기반 피드백으로 바로 처리 */
  timeoutMs: 12000,
  claude: {
    label: "Claude",
    defaultModel: "claude-sonnet-4-5",
    endpoint: "https://api.anthropic.com/v1/messages",
    apiVersion: "2023-06-01",
    maxTokens: 2500,
  },
  gemini: {
    label: "Gemini",
    /** 무료 등급에서 쓸 수 있는 Flash 모델. 더 빠르고 가벼운 대안: gemini-3.5-flash-lite */
    defaultModel: "gemini-3.8-flash",
    endpointBase: "https://generativelanguage.googleapis.com/v1beta/models",
    /** 생각(thinking) 토큰 사용량. low = 지연·토큰이 적음 (gemini-3.8-flash: low/medium/high) */
    thinkingLevel: "low",
    /** thinkingLevel을 지원하는 모델 (그 밖의 모델에는 보내지 않음) */
    thinkingLevelModels: /^gemini-(?:[3-9]|helium)/,
    /** 생각 토큰이 포함되므로 Claude보다 넉넉하게 */
    maxOutputTokens: 8192,
  },
};

/* 교사 참고용 기타 문법 오류 코드 (학생 문법 피드백 대상 아님) */
export const OTHER_ERROR_CATEGORIES = {
  SV: { label: "주어-동사 수일치" },
  VF: { label: "동사 형태" },
  VT: { label: "시제" },
  ART: { label: "관사" },
  PL: { label: "단수/복수" },
  WF: { label: "어형(비교급 등)" },
  PREP: { label: "전치사" },
  SP: { label: "철자" },
  CAP: { label: "대문자" },
  PUNC: { label: "문장부호" },
} as const;
export type OtherErrorCode = keyof typeof OTHER_ERROR_CATEGORIES;
