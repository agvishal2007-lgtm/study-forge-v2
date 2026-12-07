interface DraftSuggestion {
  excerpt: string;
  title: string;
  tip: string;
}

export function reviewDraft(text: string): DraftSuggestion[] {
  const suggestions: DraftSuggestion[] = [];
  const paragraphs = text.trim().split(/\n\s*\n/);
  const sentences = new Intl.Segmenter('en-US', { granularity: 'sentence' });

  for (const paragraph of paragraphs) {
    for (const { segment } of sentences.segment(paragraph)) {
      if (suggestions.length === 12) return suggestions;
      const excerpt = segment.trim();
      if (/\b(?:studies (?:show|suggest|prove)|research (?:shows|suggests|proves)|experts (?:say|agree))\b/i.test(excerpt)) {
        suggestions.push({ excerpt, title: 'Name the source', tip: 'If you haven’t cited it nearby, name the study or author and explain which finding supports your claim.' });
      } else if (/\b(?:a significant impact|in today['’]s (?:world|society)|plays? (?:a|an) (?:key|important|crucial|vital) role|a wide range of factors|various factors|it is important to note that)\b/i.test(excerpt)) {
        suggestions.push({ excerpt, title: 'Make the claim specific', tip: 'Name who or what changed, describe what happened, and connect one concrete example from your work to the point.' });
      } else if (/^(?:This|That|It) (?:shows|proves|demonstrates|illustrates)\b/.test(excerpt)) {
        suggestions.push({ excerpt, title: 'Connect the evidence to your point', tip: 'If the reference could be unclear, name the result, observation, or quote you mean. Explain how it supports your claim.' });
      } else if (excerpt.split(/\s+/).length > 38) {
        suggestions.push({ excerpt, title: 'Check the sentence’s main point', tip: 'Find the main claim. If the sentence also makes another point, give that point its own sentence and explain how the two connect.' });
      }
    }
  }
  return suggestions;
}
