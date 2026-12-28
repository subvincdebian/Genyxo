import { Genyxo } from '@genyxo/sdk';
import { scrubSecrets } from './scrub.js';

export const API_KEY_SECRET_ID = 'genyxo.apiKey';
export const DEFAULT_MODEL = 'gpt-4o-mini';

export interface SecretStorageLike {
  get(key: string): PromiseLike<string | undefined>;
  store(key: string, value: string): PromiseLike<void>;
}

export interface Entry {
  question: string;
  answer: string;
  note: string;
}

export interface SessionState {
  entries: Entry[];
  running: boolean;
}

export interface SessionOptions {
  secrets: SecretStorageLike;
  settings: () => { baseURL: string; model: string };
  onChange: (state: SessionState) => void;
  fetch?: typeof globalThis.fetch;
}

const MAX_ENTRIES = 50;

function redactionNote(count: number): string {
  if (count === 0) return '';
  return count === 1 ? '1 secret was removed before sending.' : `${count} secrets were removed before sending.`;
}

export class ChatSession {
  private readonly entries: Entry[] = [];
  private active: AbortController | undefined;

  constructor(private readonly options: SessionOptions) {}

  get state(): SessionState {
    return { entries: this.entries.map((entry) => ({ ...entry })), running: this.active !== undefined };
  }

  stop(): void {
    this.active?.abort();
  }

  async ask(instruction: string, selection = ''): Promise<void> {
    if (this.active || !instruction.trim()) return;
    const question = scrubSecrets(instruction.trim());
    const code = scrubSecrets(selection);
    const entry: Entry = { question: question.text, answer: '', note: '' };
    const controller = new AbortController();
    this.active = controller;
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) this.entries.shift();
    this.changed();

    try {
      const { baseURL, model } = this.options.settings();
      const apiKey = await this.options.secrets.get(API_KEY_SECRET_ID);
      if (!baseURL.trim()) throw new Error('Set the API address in Settings: genyxo.baseUrl.');
      if (!apiKey) throw new Error('Run "Genyxo: Set API Key" first.');
      const client = new Genyxo({
        apiKey,
        baseURL,
        ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
      });
      const content = code.text.trim() ? `${question.text}\n\n\`\`\`\n${code.text}\n\`\`\`` : question.text;
      const stream = client.messages.stream(
        { model: model.trim() || DEFAULT_MODEL, messages: [{ role: 'user', content }] },
        { signal: controller.signal },
      );
      for await (const chunk of stream) {
        if (!chunk.delta) continue;
        entry.answer += chunk.delta;
        this.changed();
      }
      entry.note = controller.signal.aborted ? 'Stopped.' : redactionNote(question.redactions + code.redactions);
    } catch (err) {
      entry.note = controller.signal.aborted ? 'Stopped.' : err instanceof Error ? err.message : String(err);
    } finally {
      this.active = undefined;
      this.changed();
    }
  }

  private changed(): void {
    this.options.onChange(this.state);
  }
}
