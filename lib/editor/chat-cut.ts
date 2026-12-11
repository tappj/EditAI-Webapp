const dontCut = /\b(?:don't|do not|never|without)\s+(?:auto[ -]?)?(?:cut|trim|remove|shorten)\b/i;

export function needsCutEvidence(prompt: string) {
  return !dontCut.test(prompt) &&
    /\b(?:auto[ -]?cut|first cut|rough cut|jump cuts?|dead (?:space|air|time)|silence|pauses?|retakes?|tighten|trim|shorten|pacing|cut (?:out|down))\b/i.test(prompt);
}

// Use the deterministic pause tool for a pause-only request with a clear scope.
// Leave other timing, narrative or mixed requests to Eva's editorial planner.
export function pauseCutScope(prompt: string, clipCount: number) {
  if (dontCut.test(prompt)) return undefined;
  const match = /^(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:cut(?: out)?|trim(?: out)?|remove)\s+(?:(?:out|away)\s+)?(?:all\s+)?(?:the\s+)?(?:dead (?:space|air|time)|silences?|(?:long |silent |empty )?pauses?)(?:\s+(?:in|from|on)\s+(?:the\s+)?(first|last)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+clips?)?(?:\s+only)?[.?!]*$/i.exec(prompt.trim());
  if (!match) return undefined;
  if (!match[1]) return { start: 0, end: clipCount };
  const words = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const count = Math.min(clipCount, Number(match[2]) || words.indexOf(match[2].toLowerCase()) + 1);
  return match[1].toLowerCase() === "last"
    ? { start: clipCount - count, end: clipCount }
    : { start: 0, end: count };
}

export function asksForAutomaticCut(prompt: string) {
  return /^(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:run\s+(?:an?\s+)?)?auto[ -]?cut(?:\s+(?:this|my|the)\s+(?:video|footage|edit))?[.?!]*$/i.test(prompt.trim());
}

export function requestsSpeechCaptions(prompt: string) {
  return !/\b(?:(?:don't|do not|never)\s+(?:add|generate|create)|(?:no|without))\s+(?:any\s+)?(?:captions?|subtitles?)\b/i.test(prompt) &&
    /\b(?:(?:add|generate|create|make|put)\b[^.!?]{0,45}\b(?:captions?|subtitles?)|(?:caption|subtitle)\s+(?:my|the|this|all))\b/i.test(prompt);
}

export function requestsVoiceCaptions(prompt: string) {
  return requestsSpeechCaptions(prompt) &&
    /\b(?:voice[ -]?overs?|voice[ -]record(?:ed|ings?)|recorded (?:audio|voice|narration)|recordings?|narration)\b/i.test(prompt) &&
    !/\b(?:both|all speech|entire edit)\b/i.test(prompt);
}
