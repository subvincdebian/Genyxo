import fastJson from "fast-json-stringify";

export const stringifyTokenEvent = fastJson({
  title: "TokenEvent",
  type: "object",
  properties: {
    token: { type: "string" },
    conversationId: { type: "integer" },
  },
  required: ["token", "conversationId"],
});

export const stringifyConversationEvent = fastJson({
  title: "ConversationEvent",
  type: "object",
  properties: {
    status: { type: "string" },
    conversationId: { type: "integer" },
    conversationTitle: { type: "string" },
  },
  required: ["status", "conversationId"],
});

export const stringifyDoneEvent = fastJson({
  title: "DoneEvent",
  type: "object",
  properties: {
    status: { type: "string" },
    messageId: { type: "integer" },
    creditBalance: { type: "number" },
  },
  required: ["status", "messageId", "creditBalance"],
});

export const stringifyErrorEvent = fastJson({
  title: "ErrorEvent",
  type: "object",
  properties: {
    error: { type: "string" },
    // Set when the failed turn was rolled back: null means the new chat was removed.
    conversationId: { type: "integer", nullable: true },
    rolledBack: { type: "boolean" },
  },
  required: ["error"],
});

export const stringifyThoughtEvent = fastJson({
  title: "ThoughtEvent",
  type: "object",
  properties: {
    status: { type: "string" },
    text: { type: "string" },
  },
  required: ["status", "text"],
});

export const stringifyActivityEvent = fastJson({
  title: "ActivityEvent",
  type: "object",
  properties: {
    status: { type: "string" },
    step: { type: "string" },
    /** Milliseconds since the turn started. */
    at: { type: "integer" },
    sources: { type: "array", items: { type: "string" } },
  },
  required: ["status", "step"],
});
