import { UNIT_TEMPLATES } from "./ellis-config";
import type { DB, Student, Unit, Work } from "./types";

/**
 * 해커톤 시연용 샘플 데이터: 2학년 1반 12명.
 * 초고에는 target form(should / must / have to) 오류와 한국어 어휘 공백이 들어 있습니다.
 * (수준은 교사가 2차시 이후 루브릭으로 채점해 정합니다. 아래 주석은 의도한 대략의 수준일 뿐입니다.)
 */

export const SAMPLE_CLASS = "2-1";

const LETTERS: { number: number; name: string; draft: string }[] = [
  // ---- 상위권 의도 ----
  {
    number: 1,
    name: "김하늘",
    draft: `Dear people in the 1980s,
Hello! My name is Haneul and I am a student from 2026. I am writing this letter because the earth is in danger in the future.
First, you should use public transportation instead of cars. Cars make a lot of carbon dioxide, so the air gets polluted and the earth becomes hotter.
Second, you must not to waste electricity. If you turn off the lights when you leave a room, you can save energy and reduce greenhouse gases.
Also, everyone have to recycle plastic because plastic stays in the ocean for a long time.
Thank you for reading my letter. I hope you protect the earth for us. Goodbye from the future!`,
  },
  {
    number: 2,
    name: "이준호",
    draft: `Hi, people of the 1980s!
I'm Junho, a middle school student from the year 2026. I want to give you some advice because climate change is a big problem in my time.
First, you should plants more trees. Trees take in carbon dioxide and give us 산소.
Second, you don't have to waste water and energy. Fossil fuels make greenhouse gases, and they make global warming worse.
Finally, factories must reduce pollution, so the air will be clean.
Please remember my advice. Thank you and take care!`,
  },
  {
    number: 3,
    name: "한예린",
    draft: `Dear friends in 1985,
My name is Yerin. I'm from 2026, and I'm writing to tell you how to protect our planet.
First, you must save energy. You have to turning off the TV and the computer when you don't use them. This will reduce carbon dioxide.
Second, you shouldn't cut down forests. Trees help the earth stay cool, and many animals live in them.
I know it's not easy, but small actions can change the future. Thank you for listening, and good luck!`,
  },
  {
    number: 4,
    name: "정우진",
    draft: `Hello, people in the 1980s.
I am Woojin and I live in 2026. I am writing because I want to warn you about global warming.
First, you should ride a bicycle or walk to school. Cars use fossil fuels and make greenhouse gases.
Second, you must don't use too much plastic. Plastic bags pollute the ocean and hurt sea animals.
In the future, people will must pay a lot of money for clean air, so please act now.
Thank you for reading. Bye!`,
  },
  // ---- 중위권 의도 ----
  {
    number: 5,
    name: "박서연",
    draft: `Hello. My name is Seoyeon. I am from 2026.
You should saves energy. Because the earth is getting hot.
You has to use a tumbler. Plastic cups are bad.
My mom have to drive a car every day, but she should take the bus.
Bye.`,
  },
  {
    number: 6,
    name: "최민재",
    draft: `Dear 1980s people,
I am Minjae. I am writing this letter because climate change is serious.
First, you should to recycle. Recycling is good for the environment.
Second, people doesn't have to use plastic bags because they make 쓰레기.
Also you have to turning off the lights.
Goodbye!`,
  },
  {
    number: 7,
    name: "윤지우",
    draft: `Hi! I am Jiwoo from the future. I want to tell you about climate change.
The earth is very hot in 2026 and ice is melting.
First, you must uses less electricity. It makes a lot of carbon dioxide.
Second, you should not to burn coal and everyone have to plant trees.
See you!`,
  },
  {
    number: 8,
    name: "강민서",
    draft: `Dear people of the past,
My name is Minseo and I came from 2026 by a time machine. I am writing to you because the future is in danger.
You should buy less clothes. Making clothes uses a lot of water and energy.
You must not to throw away 쓰레기 in the river. The river become dirty and fish die.
Thank you.`,
  },
  // ---- 하위권 의도 ----
  {
    number: 9,
    name: "정유나",
    draft: `Hello. I am Yuna.
Weather is very hot. 지구 is sick.
You should saves water.
You must planting 나무.
Bye.`,
  },
  {
    number: 10,
    name: "강도윤",
    draft: `Hi I am Doyun.
Climate change is bad.
he have to use bus.
We don't should use car.
We must to save 전기 because it is important.`,
  },
  {
    number: 11,
    name: "오시우",
    draft: `Hello 1980s people.
My name is Siwoo. I like soccer very much.
You should watches the World Cup. It is very fun.
Soccer players has to run fast.
Bye.`,
  },
];

/** 시연 때 '체험학생'이 불러올 수 있는 예시 초고 */
export const DEMO_DRAFT = `Dear people in the 1980s,
Hi! I am a student from 2026.
You should saves energy. Because the earth is getting hotter.
You must not to cut down trees.
Bye!`;

/** 2차 과제(2050년 친구에게) 시연용 초고 — 재그룹 시연에 사용 */
const UNIT2_DRAFTS: Record<number, string> = {
  1: `Dear my friend in 2050,
Hello! I am Haneul from 2026. I am writing to you because climate change hurts poor people more.
First, rich countries should help poor countries. They have to share clean energy technology, so everyone can use solar power.
Second, we must not waste food and water. Many people in hot countries don't have enough water.
Thank you for reading. I hope the future is fair and green!`,
  2: `Dear friend in 2050,
I'm Junho and I want to give you advice about climate inequality.
First, governments should build safe houses for people near the sea. Floods are getting worse because of global warming.
Second, we have to use public transportation. It reduces carbon dioxide and it is cheap for everyone.
Thank you and take care!`,
  3: `Dear friend in 2050,
My name is Yerin. I'm writing to tell you how to make a fair future.
First, you should give clean water to poor families. Climate change makes droughts longer.
Second, everyone has to save energy. If we save energy, we can reduce greenhouse gases.
Good luck, and thank you!`,
  4: `Hello, my friend in 2050.
I am Woojin and I want to warn you about climate inequality.
First, you should help farmers in hot countries. Their crops die because of high temperatures.
Second, we must not to use too much plastic. Plastic pollutes the ocean.
Thank you. Bye!`,
  5: `Dear friend in 2050,
My name is Seoyeon. I am writing because poor people suffer from climate change.
First, you should donate money to poor countries. They need help after floods.
Second, everyone have to recycle. Recycling reduces pollution.
Thank you!`,
  6: `Hello, friend in 2050.
I am Minjae. I want to tell you about climate change.
First, we should to plant trees in poor cities. Trees make the air clean.
Second, you must save electricity because it reduces carbon.
Bye!`,
  7: `Hi! I am Jiwoo. I am writing because climate change is unfair.
First, we have to help animals and people in hot places. They don't have water.
Second, you should use a tumbler. It reduces plastic waste.
See you!`,
  8: `Dear friend in 2050,
I am Minseo. I am writing because the earth is in danger.
You should share food with poor people. Many people are hungry because of drought.
You must not to waste water. Water is very important.
Thank you.`,
  9: `Hello. I am Yuna.
You should helps poor people.
You must save water. Water is important.
Bye.`,
  10: `Hi I am Doyun.
We should to use bus. Bus is good.
he have to recycle.
Bye.`,
  11: `Hello. My name is Siwoo.
Climate change is bad for people.
You should plants trees. Trees are good for the earth.
Bye.`,
};

export function unit2SampleDraft(number: number): string | undefined {
  return UNIT2_DRAFTS[number];
}

export function createSeed(now = new Date().toISOString()): DB {
  const students: Student[] = [
    ...LETTERS.map((l) => ({ id: `s${l.number}`, classId: SAMPLE_CLASS, number: l.number, name: l.name })),
    { id: "s12", classId: SAMPLE_CLASS, number: 12, name: "체험학생" },
  ];
  const t = UNIT_TEMPLATES[0];
  const unit: Unit = {
    id: "unit-1",
    order: 1,
    title: t.title,
    promptKo: t.promptKo,
    promptEn: t.promptEn,
    createdAt: now,
    ellisOpen: false,
  };
  const works: Work[] = LETTERS.map((l) => ({
    id: `w-unit-1-s${l.number}`,
    unitId: unit.id,
    studentId: `s${l.number}`,
    draft: l.draft,
    draftSubmittedAt: now,
  }));
  return { version: 1, students, units: [unit], works };
}
