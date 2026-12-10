/**
 * Shell words for the SSH command builder and parser: split a pasted command line the way bash, PowerShell
 * or cmd.exe would, and quote values back for each of them.
 */
export type Shell = 'posix' | 'powershell' | 'cmd';
export type Os = 'linux' | 'macos' | 'windows';
export const shellOf = (os: Os): Shell => (os === 'windows' ? 'powershell' : 'posix');

/** A word, or an operator such as | > >> && ; < <<. */
export interface Word { text: string; op?: boolean; /** The word had quotes, so it is literal (no globbing, no operator). */ quoted?: boolean }

export function detectShell(text: string): Shell {
  if (/`\r?\n/.test(text) || /\$env:/i.test(text) || /\.exe\b/i.test(text) || /(^|\s)(Get|Set|Start|New)-[A-Z]\w+/.test(text)) return 'powershell';
  if (/\^\r?\n/.test(text) || /%[A-Z_]+%/i.test(text)) return 'cmd';
  return 'posix';
}

const OPS = ['&&', '||', '>>', '<<', '2>&1', '2>', '|', '>', '<', ';', '&'];

export function tokenize(text: string, shell: Shell = detectShell(text)): Word[] {
  const out: Word[] = [];
  let cur = '', has = false, quoted = false;
  const push = () => { if (has) out.push(quoted ? { text: cur, quoted: true } : { text: cur }); cur = ''; has = false; quoted = false; };
  const s = text;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (shell === 'posix') {
      if (c === '\\') {
        if (s[i + 1] === '\n') { i++; continue; }
        if (s[i + 1] === '\r' && s[i + 2] === '\n') { i += 2; continue; }
        if (i + 1 < s.length) { cur += s[++i]; has = true; quoted = true; continue; }
      }
      if (c === "'") { const j = s.indexOf("'", i + 1); if (j < 0) throw new Error('A single quote is not closed.'); cur += s.slice(i + 1, j); has = true; quoted = true; i = j; continue; }
      if (c === '"') {
        let j = i + 1;
        for (; j < s.length && s[j] !== '"'; j++) {
          if (s[j] === '\\' && '"\\$`\n'.includes(s[j + 1])) { if (s[j + 1] !== '\n') cur += s[j + 1]; j++; } else cur += s[j];
        }
        if (j >= s.length) throw new Error('A double quote is not closed.');
        has = true; quoted = true; i = j; continue;
      }
    } else if (shell === 'powershell') {
      if (c === '`') {
        if (s[i + 1] === '\n') { i++; continue; }
        if (s[i + 1] === '\r' && s[i + 2] === '\n') { i += 2; continue; }
        if (i + 1 < s.length) { cur += s[++i]; has = true; continue; }
      }
      if (c === "'") {
        let j = i + 1;
        for (; j < s.length; j++) { if (s[j] === "'") { if (s[j + 1] === "'") { cur += "'"; j++; continue; } break; } cur += s[j]; }
        if (j >= s.length) throw new Error('A single quote is not closed.');
        has = true; quoted = true; i = j; continue;
      }
      if (c === '"') {
        let j = i + 1;
        for (; j < s.length; j++) {
          if (s[j] === '`' && j + 1 < s.length) { cur += s[++j]; continue; }
          if (s[j] === '"') { if (s[j + 1] === '"') { cur += '"'; j++; continue; } break; }
          cur += s[j];
        }
        if (j >= s.length) throw new Error('A double quote is not closed.');
        has = true; quoted = true; i = j; continue;
      }
    } else {
      if (c === '^') {
        if (s[i + 1] === '\n') { i++; continue; }
        if (s[i + 1] === '\r' && s[i + 2] === '\n') { i += 2; continue; }
        if (i + 1 < s.length) { cur += s[++i]; has = true; continue; }
      }
      if (c === '"') {
        let j = i + 1;
        for (; j < s.length; j++) { if (s[j] === '"') { if (s[j + 1] === '"') { cur += '"'; j++; continue; } break; } cur += s[j]; }
        if (j >= s.length) throw new Error('A double quote is not closed.');
        has = true; quoted = true; i = j; continue;
      }
    }
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { push(); continue; }
    const op = OPS.find((o) => s.startsWith(o, i));
    if (op && !(op === '&' && shell !== 'posix') && !(op === '2>' && has)) {
      push();
      out.push({ text: op, op: true });
      i += op.length - 1;
      continue;
    }
    cur += c; has = true;
  }
  push();
  return out;
}

/** The words of the first command of a pipeline or list (everything before the first operator). */
export function firstCommand(words: Word[]): { words: string[]; rest: Word[] } {
  const i = words.findIndex((w) => w.op);
  return i < 0 ? { words: words.map((w) => w.text), rest: [] } : { words: words.slice(0, i).map((w) => w.text), rest: words.slice(i) };
}

const POSIX_SAFE = /^[A-Za-z0-9_@%+=:,./~^-]+$/;
const PS_SAFE = /^[A-Za-z0-9_%+=:./\\~!-][A-Za-z0-9_%+=:./\\~!@-]*$/;
const CMD_SAFE = /^[A-Za-z0-9_@+=:,./\\~-]+$/;

/** One word, quoted only when the shell needs it. `~` at the start stays unquoted so the shell expands it. */
export function quote(value: string, shell: Shell): string {
  if (value === '') return shell === 'posix' ? "''" : '""';
  if (shell === 'posix') {
    if (POSIX_SAFE.test(value)) return value;
    const m = /^(~[\w.-]*\/)(.*)$/.exec(value);
    if (m && m[2] && POSIX_SAFE.test(m[1])) return m[1] + quote(m[2], shell);
    return `'${value.replace(/'/g, `'\\''`)}'`;
  }
  if (shell === 'powershell') {
    if (PS_SAFE.test(value)) return value;
    // $env:USERPROFILE paths must stay expandable: double quotes, with " and ` escaped.
    if (/^\$env:/i.test(value)) return `"${value.replace(/[`"]/g, (c) => `\`${c}`)}"`;
    return `'${value.replace(/'/g, "''")}'`;
  }
  return CMD_SAFE.test(value) ? value : `"${value.replace(/"/g, '""')}"`;
}

export const join = (words: string[], shell: Shell) => words.map((w) => quote(w, shell)).join(' ');

/** A local path written for the OS: ~/x becomes $env:USERPROFILE\x on Windows. */
export function localPath(p: string, os: Os): string {
  if (os !== 'windows') return p;
  if (p === '~') return '$env:USERPROFILE';
  if (p.startsWith('~/')) return `$env:USERPROFILE\\${p.slice(2).replace(/\//g, '\\')}`;
  return p;
}
/** A Windows path pasted into a command, read back as the ~ form the builder uses. */
export function homePath(p: string): string {
  const m = /^(?:\$env:USERPROFILE|%USERPROFILE%)[\\/](.*)$/i.exec(p);
  return m ? `~/${m[1].replace(/\\/g, '/')}` : p;
}
