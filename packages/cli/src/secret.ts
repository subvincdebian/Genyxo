import type { ReadStream } from 'node:tty';

export type SecretInput = Pick<ReadStream, 'isTTY' | 'setRawMode' | 'resume' | 'pause' | 'on' | 'off'>;

export function readSecret(
  prompt: string,
  input: SecretInput = process.stdin,
  show: (text: string) => void = (text) => process.stderr.write(text),
): Promise<string> {
  if (!input.isTTY) return Promise.resolve('');
  return new Promise((resolve, reject) => {
    let secret = '';
    const finish = (settle: () => void) => {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
      show('\n');
      settle();
    };
    const onData = (chunk: Buffer | string) => {
      const text = chunk.toString();
      if (text.startsWith('\u001b')) return;
      for (const char of text) {
        if (char === '\r' || char === '\n') return finish(() => resolve(secret));
        if (char === '\u0003' || char === '\u0004') return finish(() => reject(new Error('Cancelled')));
        if (char === '\u007f' || char === '\b') secret = secret.slice(0, -1);
        else if (char >= ' ') secret += char;
      }
    };
    show(prompt);
    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}
