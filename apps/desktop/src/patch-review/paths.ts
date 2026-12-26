const protectedNames = new Set([
  '.git', '.hg', '.svn', '.jj', '.gitconfig', '.gitmodules', '.gitattributes', '.git-credentials',
  '.ssh', '.aws', '.gnupg', '.codex', '.npmrc', '.netrc', '_netrc', '.pypirc',
]);

/** Lexical checks only. A native reader/writer must still resolve real paths and reject links. */
export function portablePathKey(path: string): string {
  if (typeof path !== 'string' || !path || path.length > 512)
    throw new Error('Expected a bounded repository-relative path');
  function validate(segment: string) {
    if (!segment || segment === '.' || segment === '..' || segment.length > 255 ||
        /[\\/:*?"<>|~\p{Cc}\p{Cf}\p{Surrogate}]/u.test(segment) || /[.\s]$/u.test(segment))
      throw new Error('Non-portable repository path: ' + JSON.stringify(path));
  }
  return path.split('/').map(segment => {
    validate(segment);
    const key = segment.normalize('NFKC').toLowerCase();
    validate(key);
    const device = key.split('.', 1)[0].trimEnd();
    if (protectedNames.has(key) || key === '.env' || key.startsWith('.env.') ||
        /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|conin\$|conout\$)$/u.test(device) ||
        /\.(?:pem|key|p12|pfx)$/u.test(key))
      throw new Error('Protected repository path: ' + JSON.stringify(path));
    return key;
  }).join('/');
}

export function patchPath(prefix: 'a/' | 'b/', path: string): string {
  const name = prefix + path;
  if (/^[A-Za-z0-9/_.-]+$/u.test(name)) return name;
  let quoted = '"';
  for (const b of new TextEncoder().encode(name)) {
    if (b === 0x5C || b === 0x22) quoted += '\\' + String.fromCharCode(b);
    else if (b >= 0x20 && b < 0x7F) quoted += String.fromCharCode(b);
    else quoted += '\\' + b.toString(8).padStart(3, '0');
  }
  return quoted + '"';
}
