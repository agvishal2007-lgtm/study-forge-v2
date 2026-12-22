/** Placeholder examples that sound like the course, picked from its name. Never saved as content. */
export type CourseExample = { front: string; back: string; topic: string; unit: string };

const subjects: Array<[RegExp, CourseExample]> = [
  [/bio|life science|anatom|physiolog/iu, { front: 'What does a mitochondrion do?', back: 'It releases energy the cell can use', topic: 'Cell structure', unit: 'Cells' }],
  [/chem/iu, { front: 'What is a mole?', back: '6.022 × 10²³ particles', topic: 'Atoms and ions', unit: 'Matter' }],
  [/physic/iu, { front: 'What is Newton’s second law?', back: 'Force equals mass times acceleration', topic: 'Forces and motion', unit: 'Mechanics' }],
  [/algebra|calc|math|geometr|statistic|trig/iu, { front: 'What is the slope of y = 3x + 2?', back: '3', topic: 'Linear equations', unit: 'Functions' }],
  [/histor|government|civics|politic/iu, { front: 'What caused the French Revolution?', back: 'Debt, hunger and unequal taxes', topic: 'Causes of the war', unit: 'Unit 1' }],
  [/english|literat|writing|composition|reading/iu, { front: 'What is a metaphor?', back: 'A comparison without “like” or “as”', topic: 'Theme and evidence', unit: 'Essays' }],
  [/spanish|french|german|chinese|japanese|latin|language/iu, { front: 'How do you say “library” in Spanish?', back: 'La biblioteca', topic: 'Everyday verbs', unit: 'Vocabulary' }],
  [/comput|program|coding|software/iu, { front: 'What is a loop?', back: 'Code that repeats until a condition ends it', topic: 'Loops and functions', unit: 'Basics' }],
  [/econ|business|market|financ|account|manage/iu, { front: 'What is opportunity cost?', back: 'The next best choice you give up', topic: 'Supply and demand', unit: 'Markets' }],
  [/psych|sociolog/iu, { front: 'What is classical conditioning?', back: 'Learning by linking two signals', topic: 'Memory and learning', unit: 'The mind' }],
];

export function courseExample(name = ''): CourseExample {
  return subjects.find(([pattern]) => pattern.test(name))?.[1]
    ?? { front: 'A question, term or idea', back: 'The answer you want to remember', topic: 'Week 1 basics', unit: 'Chapter 1' };
}
