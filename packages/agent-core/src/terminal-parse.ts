/** Pure terminal parsing helpers shared by shell-env and the Terminal UI. */

export function parseDotEnv(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const match = line.match(
      /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/,
    );
    if (!match) continue;

    const key = match[1];
    let val = match[2].trim();

    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }

    result[key] = val;
  }
  return result;
}

export function parseExportCommand(
  command: string,
): Record<string, string> | null {
  const trimmed = command.trim();
  if (!trimmed.startsWith('export ') && trimmed !== 'export') return null;

  const rest = trimmed.slice(7).trim();
  if (!rest) return null;

  const result: Record<string, string> = {};
  const regex = /([A-Za-z_][A-Za-z0-9_]*)=(?:"([^"]*)"|'([^']*)'|([^\s;]+))/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(rest)) !== null) {
    const key = match[1];
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    result[key] = val;
  }

  return Object.keys(result).length > 0 ? result : null;
}

const INTERACTIVE_PATTERNS = [
  /^sudo\b/,
  /^git\s+add\s+-[p|i]\b/,
  /^git\s+commit\s*$/,
  /^npm\s+init(?!\s+-y)\b/,
  /^yarn\s+create\b/,
  /^pnpm\s+create\b/,
  /^(?:nano|vim|vi|emacs|less|more|top|htop)\b/,
  /^(?:python|python3|node|irb|php\s+-a)\s*$/,
  /^ssh\b/,
];

export function isInteractiveCommand(command: string): boolean {
  const trimmed = command.trim();
  return INTERACTIVE_PATTERNS.some((pattern) => pattern.test(trimmed));
}
