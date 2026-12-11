/** Plain user intent; the hosted AI service applies its private editing guidance. */
export const defaultReferenceRequest = "Use this style reference.";

const voiceoverContext = /\b(?:voice[ -]?over|record (?:it |them )?later|unrecorded)\b/i;
export function isTextTemplateRequest(prompt: string) {
  if ((voiceoverContext.test(prompt) || /\bb[ -]?roll\b/i.test(prompt)) &&
      !/\btemplates?\b/i.test(prompt)) return false;
  return /\b(?:templates?|placeholders?|fill (?:in )?the (?:gaps|blanks)|(?:leave|use|add|keep) (?:some )?fillers?)\b/i.test(
    prompt,
  );
}

export function requestsReferenceText(prompt: string) {
  const withoutText = prompt.replace(
    /\b(?:no|without|(?:do not|don['’]t) add|skip|leave out)\s+(?:(?:any|new)\s+)*(?:captions?|subtitles?|text|titles?)\b/gi,
    "",
  );
  if (/\b(?:captions?|subtitles?|text|titles?|headings?|typography|fonts?|on[- ]screen words)\b/i.test(withoutText)) return true;
  if (withoutText !== prompt || /\b(?:only|just) (?:match |copy |adjust )?(?:pacing|cuts?|grading|colors?)\b/i.test(prompt)) return false;
  return prompt === defaultReferenceRequest ||
    /\b(?:edit|match|copy|recreate|replicate|use|style|make)\b.{0,60}\b(?:this|reference|same|that)\b.{0,24}\b(?:style|format|look|video)\b/i.test(prompt);
}

export function requestsExistingTextStyle(prompt: string) {
  return /\b(?:my|existing|current|selected|these|the current)\s+(?:on[- ]screen\s+)?(?:text|titles?|captions?|subtitles?)\b/i.test(prompt) &&
    /\b(?:style|restyle|format|match|change|copy)\b/i.test(prompt) &&
    !/\b(?:pacing|cuts?|edit pacing|speed|zoom|voiceover)\b/i.test(prompt);
}

export function explicitlyNoSpeech(prompt: string) {
  return /\b(?:no (?:spoken )?(?:audio|speech|dialogue|voiceover|talking)|music[- ]only|only music|instrumental only|silent footage)\b/i.test(prompt);
}

export function referenceTextMode(prompt: string, hasSpeech: boolean, hasText: boolean, visualAssembly = false) {
  if (isTextTemplateRequest(prompt)) return "template";
  if (hasText && requestsExistingTextStyle(prompt)) return "restyle";
  if (visualAssembly && (voiceoverContext.test(prompt) ||
      !/\b(?:captions?|subtitles?|text|titles?|headings?|typography|fonts?)\b/i.test(prompt)))
    return undefined;
  if (!hasSpeech && requestsReferenceText(prompt)) return hasText ? "restyle" : "template";
  return undefined;
}

export function isReferenceSpeechWord(text: string) {
  const word = text.trim();
  return /[\p{L}\p{N}]/u.test(word) &&
    !/^(?:\[|\()\s*(?:(?:background |instrumental )?music(?: (?:plays|playing|continues))?|instrumental|silence|no (?:audio|speech|dialogue)|applause|inaudible)\s*(?:\]|\))$/i.test(word);
}
