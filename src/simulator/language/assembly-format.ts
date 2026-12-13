/** @format */

import { keymap, type Command } from '@codemirror/view';
import type { Extension } from '@codemirror/state';

/**
 * Document formatting (task -1792838400000-0 follow-up): deterministic
 * whitespace normalization for assembly source. Section directives and
 * labels sit at column 0, instructions indent two spaces, operands are
 * joined with a single ", " separator, trailing whitespace is dropped and
 * each comment is separated by two spaces. Pure — headless-testable.
 */

/** Splits off a `;`/`#` comment and the trimmed code that precedes it. */
function splitComment(raw: string): { code: string; comment: string } {
  const commentStart = raw.search(/[;#]/);
  if (commentStart === -1) return { code: raw, comment: '' };
  return { code: raw.slice(0, commentStart), comment: raw.slice(commentStart).trim() };
}

/** Formats one source line. */
function formatLine(raw: string): string {
  const { code, comment } = splitComment(raw);
  const trimmed = code.trim();
  if (trimmed === '') {
    return comment;
  }
  const tokens = trimmed.split(/[,\s]+/).filter((token) => token.length > 0);

  // An optional leading `name:` label definition.
  let label = '';
  let rest = tokens;
  if (/^[A-Za-z_]\w*:$/.test(tokens[0] ?? '')) {
    label = tokens[0];
    rest = tokens.slice(1);
  }

  const head = rest[0] ?? '';
  const operands = rest.slice(1).join(', ');
  const body = [label, head, operands].filter(Boolean).join(' ');

  // Labels and directives stay at column 0; instructions indent two spaces.
  const line = label !== '' || head.startsWith('.') ? body : `  ${body}`;
  return comment === '' ? line : `${line}  ${comment}`;
}

/** Formats a whole assembly document (LF-normalized). */
export function formatAssembly(source: string): string {
  return source
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(formatLine)
    .join('\n');
}

/** Shift+Alt+F — format the whole document in place. */
const formatDocumentCommand: Command = (view) => {
  const formatted = formatAssembly(view.state.doc.toString());
  if (formatted === view.state.doc.toString()) return false;
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: formatted },
    scrollIntoView: true,
  });
  return true;
};

/** The format keymap for the support bundle. */
export function assemblyFormatting(): Extension {
  return keymap.of([{ key: 'Shift-Alt-f', run: formatDocumentCommand }]);
}