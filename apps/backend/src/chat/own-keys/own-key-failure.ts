import { HttpException } from "@nestjs/common";

const FAILURES = {
  own_key_missing: [
    400,
    "This model needs your own API key. Add it in Settings.",
  ],
  own_key_rejected: [
    400,
    "The provider did not accept your API key, or the key has no access to this model.",
  ],
  own_key_funds: [
    400,
    "Your account at the provider is out of funds or quota. Top it up there and try again.",
  ],
  own_key_limit: [
    429,
    "The provider's rate limit for your API key is reached. Try again in a moment.",
  ],
  own_key_model: [
    400,
    "This model is not available for your API key. Choose another model.",
  ],
  own_key_too_long: [
    400,
    "The conversation is too long for this model. Start a new chat or choose another model.",
  ],
  own_key_refused: [
    400,
    "The provider refused the request to this model. Choose another model.",
  ],
  own_key_unavailable: [
    503,
    "The provider is not responding right now. Try again in a moment.",
  ],
  own_key_images: [
    400,
    "This model cannot see images. Choose another model of yours.",
  ],
  own_key_scan: [
    400,
    "This PDF is a scan without text. Choose a Gemini model to read it.",
  ],
  own_key_address: [
    400,
    "This address cannot be used. Enter the public HTTPS address of the service's API.",
  ],
  own_key_list: [
    400,
    "This service did not return a list of models. Enter the model names by hand.",
  ],
} as const;

export type OwnKeyFailureCode = keyof typeof FAILURES;

export class OwnKeyFailure extends HttpException {
  constructor(readonly code: OwnKeyFailureCode) {
    const [status, message] = FAILURES[code];
    super({ statusCode: status, message, code }, status);
    this.message = message;
  }
}

function codeOf(error: unknown): OwnKeyFailureCode {
  const source = (error ?? {}) as {
    status?: unknown;
    code?: unknown;
    message?: unknown;
  };
  const status = Number(source.status) || 0;
  const text = [source.message, source.code]
    .filter((part) => typeof part === "string")
    .join(" ");
  if (
    status === 402 ||
    /insufficient_quota|insufficient credits|credit balance|billing/i.test(text)
  )
    return "own_key_funds";
  if (
    status === 401 ||
    status === 403 ||
    /api[_ ]key[_ ](?:not valid|invalid)|invalid[_ ]api[_ ]key/i.test(text)
  )
    return "own_key_rejected";
  if (status === 429) return "own_key_limit";
  if (
    status === 413 ||
    /context.?length|too long|maximum context|token count/i.test(text)
  )
    return "own_key_too_long";
  if (status === 404) return "own_key_model";
  if (status >= 400 && status < 500 && status !== 408) return "own_key_refused";
  return "own_key_unavailable";
}

export const ownKeyFailure = (error: unknown) =>
  error instanceof OwnKeyFailure ? error : new OwnKeyFailure(codeOf(error));
