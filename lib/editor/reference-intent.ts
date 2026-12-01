/** Plain user intent; the hosted AI service applies its private editing guidance. */
export const defaultReferenceRequest = "Use this style reference.";

export function isTextTemplateRequest(prompt: string) {
  return /\b(?:templates?|placeholders?|fill (?:in )?the (?:gaps|blanks)|(?:leave|use|add|keep) (?:some )?fillers?)\b/i.test(
    prompt,
  );
}
