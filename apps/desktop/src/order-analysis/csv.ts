/** Restricted, local text input; count physical lines, not logical records. */
export interface CsvRecord {
  fields: string[];
  firstLine: number;
  lastLine: number;
}

export function readOrdersCsv(input: string): CsvRecord[] {
  if (input.length > 2_000_000) throw new Error('CSV exceeds 2,000,000 characters');
  const records: CsvRecord[] = [];
  let fields: string[] = [], value = '', quoted = false, closed = false, touched = false;
  let line = 1, firstLine = 1;
  const field = () => { fields.push(value); value = ''; closed = false; };
  const record = () => {
    if (touched) {
      field();
      if (records.length >= 20_001) throw new Error('CSV exceeds 20,000 orders');
      records.push({ fields, firstLine, lastLine: line });
      fields = [];
    }
    touched = false;
  };
  const fail = (message: string): never => { throw new Error('CSV line ' + line + ': ' + message); };
  for (let i = input.charCodeAt(0) === 0xFEFF ? 1 : 0; i < input.length; i++) {
    const c = input[i];
    if (c === '\r' || c === '\n') {
      const crlf = c === '\r' && input[i + 1] === '\n';
      if (quoted) value += crlf ? '\r\n' : c;
      else record();
      if (crlf) i++;
      line++;
      if (!quoted) firstLine = line;
      continue;
    }
    touched = true;
    if (c === '\0') fail('NUL character');
    if (quoted) {
      if (c !== '"') value += c;
      else if (input[i + 1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === ',') {
      if (fields.length === 2) fail('expected three columns');
      field();
    } else if (closed) fail('unexpected character after closing quote');
    else if (c === '"') {
      if (value !== '') fail('unexpected quote inside unquoted field');
      quoted = true;
    } else value += c;
  }
  if (quoted) fail('unterminated quoted field starting on line ' + firstLine);
  record();
  return records;
}

export function spreadsheetCell(value: string): string {
  // Quoting alone does not stop spreadsheet applications from evaluating a formula.
  // Defend against full-width formula prefixes and trimmed control/format characters.
  const canonical = value.normalize('NFKC');
  if (/^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(canonical) || /^[\s\p{Cf}]*[\t\r\n]/u.test(canonical))
    value = "'" + value;
  return /[",\r\n]/u.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}
