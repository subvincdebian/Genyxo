// A question about part of an answer carries that part as a Markdown quote
// above the question: models read it naturally, and the chat shows it as a
// quote card in the user's message.

const MAX_QUOTE = 4000;

export function quoteMessage(quote: string, question: string) {
  const text = quote.replace(/\r\n?/g, "\n").trim().slice(0, MAX_QUOTE);
  const quoted = text
    .split("\n")
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
  return `${quoted}\n\n${question.trim()}`;
}

/** A message's leading quote and the rest, or null when it starts with none. */
export function splitQuote(text: string): { quote: string; rest: string } | null {
  const match = /^((?:>[^\n]*(?:\n|$))+)\s*/.exec(text);
  if (!match) return null;
  const quote = match[1]
    .split("\n")
    .map((line) => line.replace(/^> ?/, ""))
    .join("\n")
    .trim();
  return quote ? { quote, rest: text.slice(match[0].length) } : null;
}
