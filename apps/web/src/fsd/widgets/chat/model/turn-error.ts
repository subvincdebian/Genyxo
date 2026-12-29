type Translate = (key: string, fallback: string) => string;

export function turnFailure(status: number, detail: string, t: Translate): { title: string; detail: string; needsCredits?: boolean } {
  const text = detail.replace(/\s+/g, " ").trim();
  if (status === 401) return { title: t("chat.failed.sign_in", "Please sign in to send messages."), detail: "" };
  if (status === 402 || /not enough credits|insufficient credits|top up/i.test(text))
    return { title: t("chat.failed.credits", "Not enough credits for this model."), detail: text, needsCredits: true };
  if (/safety filter|flagged|declined/i.test(text)) return { title: t("chat.failed.declined", "The model declined this request."), detail: text };
  if (/^429|busy|overloaded|rate.?limit|provider returned error/i.test(text)) return { title: t("chat.failed.busy", "The model is busy right now. Try again or choose another one."), detail: "" };
  if (status === 429 || /daily (free )?(image )?allowance|resets at|too many requests/i.test(text))
    return { title: t("chat.failed.limit", "You've reached a limit for now."), detail: text };
  if (/unavailable|not found|not supported|no longer/i.test(text))
    return { title: t("chat.failed.unavailable", "This model isn't available right now. Choose another one and try again."), detail: text };
  if (/timeout|timed out|network|failed to fetch|connection/i.test(text))
    return { title: t("chat.failed.connection", "The connection dropped before the answer arrived."), detail: "" };
  return { title: t("chat.failed.title", "The model couldn't answer this message."), detail: text };
}
