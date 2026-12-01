// FAQPage structured data. Must match the questions and answers shown on
// /policies/faq word for word (widgets/faq/ui/FaqPrivacyLayout.tsx);
// tests/seo.spec.ts checks that every entry appears on the page.
export const faqEntries: { question: string; answer: string }[] = [
  { question: "What is Genyxo?", answer: "Genyxo is a unified platform that provides manual access to the latest artificial intelligence models (like GPT-4, Claude, Gemini, etc.) all in one place. Instead of buying multiple subscriptions for different AI services, you can use our single interface to interact with any model you need." },
  { question: "Do I need multiple accounts for different AI models?", answer: "No. One of the main benefits of Genyxo is that you only need one account with us to access a wide variety of both paid and free AI models from different providers." },
  { question: "How does the credit system work?", answer: "We use a transparent \"Pay-as-you-go\" system. You purchase a package of credits, and every time you send a message to an AI, a fixed amount of credits is deducted. The cost is static per message but varies depending on which AI model you choose (e.g., smarter models cost more credits per message)." },
  { question: "Do my credits expire?", answer: "No. Your purchased credit packages do not expire. They will remain securely in your Genyxo account until you decide to use them." },
  { question: "Are credit costs affected by message length?", answer: "No! Unlike API providers that charge by \"tokens\" (which means long texts cost you more), Genyxo charges a fixed price per message. The cost remains the same regardless of how long your prompt is or how detailed the AI's response is." },
  { question: "Can I get a refund if the AI gives a bad answer?", answer: "Since the computational cost on our end remains the same regardless of the content of the response, credits are non-refundable once an AI successfully generates an answer. We recommend tweaking your prompt for better results." },
  { question: "Which models are available on Genyxo?", answer: "We continuously update our library to include industry-leading models. Currently, you can access top-tier models from OpenAI, Anthropic, Google, and others. The full list and their fixed per-message prices are always visible in your chat interface." },
  { question: "Why did the AI give me incorrect information?", answer: "Artificial Intelligence models can occasionally produce inaccurate information, biased content, or \"hallucinations\" (invented facts). Genyxo provides the bridge to these models, but we do not author their responses. Always verify critical or sensitive data." },
  { question: "Does Genyxo use my data to train models?", answer: "Absolutely not. We never use your prompts, conversations, or generated content to train our own models, nor do we sell your interaction data to third parties." },
  { question: "Are my conversations private?", answer: "Yes. All interactions between your browser and Genyxo are encrypted via standard SSL technology. Data sent to the third-party AI providers is handled securely and anonymized wherever possible according to our Privacy Policy." },
  { question: "What if a system error occurs and my credits are gone?", answer: "If an AI model fails to generate a response due to a technical glitch or server timeout on our end, your credits should not be deducted. If you notice an unfair deduction: Write to our Telegram support: @gmblessed Or email us at: info@genyxo.com Include your account email and the approximate time of the error. Please remember to dispute any charges within 14 days of the incident." },
];

export function faqStructuredData() {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqEntries.map(entry => ({
      "@type": "Question",
      name: entry.question,
      acceptedAnswer: { "@type": "Answer", text: entry.answer },
    })),
  };
}
