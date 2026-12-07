const choices: ReadonlyArray<{ phrase: string; options: string; tip: string }> = [
  { phrase: 'in order to', options: 'to', tip: 'Use “to” when the phrase simply introduces a purpose.' },
  { phrase: 'due to the fact that', options: 'because', tip: 'Use “because” to connect a cause with its effect.' },
  { phrase: 'in spite of the fact that', options: 'although, even though', tip: 'Use “although” to introduce a contrast.' },
  { phrase: 'at this point in time', options: 'now, currently', tip: 'Use a date or period if the timing matters to your argument.' },
  { phrase: 'prior to', options: 'before', tip: 'Use “before” for a plain statement about timing.' },
  { phrase: 'subsequent to', options: 'after', tip: 'Use “after” to put two events in order.' },
  { phrase: 'utilize', options: 'use, apply, put to work', tip: 'Choose “apply” for a rule or method. “Use” fits most everyday actions.' },
  { phrase: 'facilitate', options: 'help, enable, make easier', tip: 'Name what becomes easier and how.' },
  { phrase: 'demonstrate', options: 'show, illustrate, establish', tip: 'Use “establish” only if the evidence supports that level of certainty.' },
  { phrase: 'significant', options: 'substantial, statistically significant, measurable', tip: 'Keep “statistically significant” when you mean a test result. Otherwise, name the amount or effect.' },
  { phrase: 'a large number of', options: 'many, a specific count', tip: 'Give the count if the source provides it.' },
  { phrase: 'a wide variety of', options: 'several kinds of, a specific list', tip: 'Name the categories that matter to your point.' },
  { phrase: 'very important', options: 'central, essential, consequential', tip: 'Explain what depends on it. “Essential” implies it is required.' },
  { phrase: 'impact', options: 'effect, change, influence', tip: 'Use “effect” if you have evidence of a result. Use “influence” for a more limited claim.' },
  { phrase: 'indicate', options: 'suggest, show, point to', tip: '“Suggest” leaves room for uncertainty. “Show” makes a stronger claim.' },
  { phrase: 'things', options: 'factors, examples, observations', tip: 'Name the precise items you are referring to.' },
  { phrase: 'good', options: 'effective, accurate, beneficial', tip: 'Choose the word that tells the reader how you judged it.' },
  { phrase: 'bad', options: 'ineffective, inaccurate, harmful', tip: 'Describe what was wrong or who was affected.' },
];

export function wordChoices(draft: string, query: string) {
  const term = query.trim().toLowerCase();
  return choices.filter(({ phrase }) => term
    ? phrase.includes(term)
    : new RegExp(`\\b${phrase}\\b`, 'i').test(draft));
}
