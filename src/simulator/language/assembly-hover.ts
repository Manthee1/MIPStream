/** @format */

import { EditorView, hoverTooltip } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import type { AssemblerConfig, InstructionConfig } from '@/shared/types/isa';
import { advanceRegisterNames, registerDescriptions } from '@/shared/utils/registers';
import { parseSignedValue } from '@/core/assembler/values';
import { findLabelDefinitions } from './assembly-navigation';
import { resolveCompletionSlot } from './operand-slots';

/**
 * Hover documentation (task -1792838400000-0 follow-up): the token under
 * the caret resolves to a tooltip — mnemonics (description, operand
 * template and the type's encoding layout), registers (role +
 * documentation), numeric literals (base conversions), data/section
 * directives and labels (their definition line). `buildHoverInfo` is pure
 * and headless-testable; only the tooltip plumbing touches the DOM.
 */

/** Directive documentation — the assembler's fixed vocabulary. */
const DIRECTIVE_DOCS: Record<string, string> = {
  '.data': 'Starts the data section — data labels and .word/.half/.byte initializers.',
  '.text': 'Starts the text section — instructions and text labels.',
  '.word': 'Emits 4-byte values (comma-separated) into the data image.',
  '.half': 'Emits 2-byte values into the data image.',
  '.byte': 'Emits 1-byte values into the data image.',
};

/** One resolvable hover: the token span plus its rendered content. */
export interface HoverInfo {
  /** The hovered token's 0-based column span on its line. */
  token: { from: number; to: number };
  /** Headline — the token plus its role (e.g. "$t0 — Temporary"). */
  title: string;
  /** Muted secondary lines (documentation, template, conversions). */
  rows: string[];
  /** Monospace encoding layout (mnemonics only). */
  encoding?: string;
}

/** The token (whitespace/comma-separated) covering a caret column, if any. */
export function tokenAtColumn(lineText: string, column: number): { text: string; from: number; to: number } | null {
  // Only the code part (before any comment) contains tokens.
  const commentStart = lineText.search(/[;#]/);
  const code = commentStart === -1 ? lineText : lineText.slice(0, commentStart);
  let index = 0;
  while (index < code.length) {
    while (index < code.length && /[\s,]/.test(code[index])) index++;
    if (index >= code.length) break;
    const start = index;
    while (index < code.length && !/[\s,]/.test(code[index])) index++;
    if (column >= start && column <= index) {
      return { text: code.slice(start, index), from: start, to: index };
    }
  }
  return null;
}

/** Register index for `$t0` / `$5` style tokens (null for anything else). */
function registerIndexOf(text: string): number | null {
  if (!text.startsWith('$')) return null;
  const name = text.slice(1);
  const named = advanceRegisterNames.indexOf(name);
  if (named !== -1) return named;
  const numeric = Number(name);
  return Number.isInteger(numeric) && numeric >= 0 && numeric < 32 ? numeric : null;
}

/** Base-conversion rows for a numeric literal token (null otherwise). */
function numberRows(text: string): string[] | null {
  if (!/^-?(0x[0-9a-fA-F]+|0b[01]+|\d+)$/.test(text)) return null;
  const value = parseSignedValue(text);
  if (value === null) return null;
  const unsigned = value < 0 ? value >>> 0 : value;
  const rows = [`decimal ${value}`, `hex 0x${unsigned.toString(16).toUpperCase()}`, `binary 0b${unsigned.toString(2)}`];
  if (value < 0) rows.push(`two's complement (32-bit) of ${value}`);
  return rows;
}

/** The instruction's type layout: every field with its bit segments. */
function encodingLayout(config: AssemblerConfig, instruction: InstructionConfig): string | undefined {
  if (instruction.type === undefined) return undefined;
  const typeConfig = config.instruction_types.find((candidate) => candidate.type === instruction.type);
  if (typeConfig === undefined) return undefined;
  const parts: string[] = [];
  for (const fieldName of typeConfig.fields) {
    const field = config.fields.find((candidate) => candidate.field === fieldName);
    if (field === undefined) continue;
    const ranges = field.ranges.map(([start, end]) => `${end}:${start}`).join('+');
    parts.push(`${field.field}[${ranges}]`);
  }
  const values = { ...typeConfig.default_field_values, ...instruction.field_values };
  const entries = Object.entries(values).map(([field, value]) => `${field}=0x${value.toString(16)}`);
  const layout = parts.join(' ');
  return entries.length > 0 ? `${layout} — ${entries.join(' ')}` : layout;
}

/**
 * Resolves the hover content for the token under a caret column of one
 * line. Statement-position tokens resolve mnemonics first; elsewhere
 * labels win (an identifier named like a mnemonic in operand position is
 * a label reference). Registers and numeric literals resolve anywhere.
 */
export function buildHoverInfo(
  config: AssemblerConfig,
  source: string,
  lineText: string,
  column: number,
): HoverInfo | null {
  const token = tokenAtColumn(lineText, column);
  if (token === null) return null;
  const text = token.text;

  // Registers: $t0 / $5 — role and documentation.
  const register = registerIndexOf(text);
  if (register !== null) {
    const description = registerDescriptions[register];
    return {
      token,
      title: `${text} — ${description?.label ?? `register ${register}`}`,
      rows: description === undefined ? [] : [description.description],
    };
  }

  // Numeric literals: base conversions.
  const numbers = numberRows(text);
  if (numbers !== null) {
    return { token, title: text, rows: numbers };
  }

  // Directives.
  if (text.startsWith('.')) {
    const doc = DIRECTIVE_DOCS[text.toLowerCase()];
    return doc === undefined ? null : { token, title: text, rows: [doc] };
  }

  // Mnemonic vs label — statement position prefers the mnemonic.
  const atStatement = resolveCompletionSlot(lineText, token.from + 1).kind === 'statement';
  const instruction = config.instruction_set_config.find(
    (candidate) => candidate.mnemonic.toLowerCase() === text.toLowerCase(),
  );
  if (atStatement && instruction !== undefined) {
    const rows: string[] = [];
    if (instruction.operands.length > 0) {
      rows.push(`operands: ${instruction.operands.map((operand) => operand[0]).join(', ')}`);
    }
    if (instruction.description !== undefined) rows.push(instruction.description);
    return { token, title: instruction.mnemonic, rows, encoding: encodingLayout(config, instruction) };
  }

  const labelLine = findLabelDefinitions(source).get(text);
  if (labelLine !== undefined) {
    return { token, title: `${text} — label`, rows: [`defined at line ${labelLine}`] };
  }
  if (!atStatement && instruction !== undefined) {
    // A mnemonic named outside statement position: still document it.
    return { token, title: instruction.mnemonic, rows: [instruction.description ?? ''] };
  }
  return null;
}

/** Tooltip DOM (theme classes styled by `hoverTooltipTheme`). */
function createTooltipDom(info: HoverInfo): HTMLElement {
  const dom = document.createElement('div');
  dom.className = 'cm-asm-hover';
  const title = document.createElement('div');
  title.className = 'cm-asm-hover-title';
  title.textContent = info.title;
  dom.appendChild(title);
  for (const row of info.rows) {
    if (row === '') continue;
    const rowEl = document.createElement('div');
    rowEl.className = 'cm-asm-hover-row';
    rowEl.textContent = row;
    dom.appendChild(rowEl);
  }
  if (info.encoding !== undefined) {
    const encoding = document.createElement('div');
    encoding.className = 'cm-asm-hover-encoding';
    encoding.textContent = info.encoding;
    dom.appendChild(encoding);
  }
  return dom;
}

/** Jagged, theme-variable tooltip chrome (the CM base theme is light-only). */
const hoverTooltipTheme = EditorView.theme({
  '.cm-tooltip.cm-tooltip-hover': {
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-primary)',
    border: '1px solid var(--border-color)',
    borderRadius: '0',
  },
  '.cm-asm-hover': { padding: '4px 8px', maxWidth: '440px' },
  '.cm-asm-hover-title': { color: 'var(--text-primary)', fontWeight: '600' },
  '.cm-asm-hover-row': { color: 'var(--text-secondary)', fontSize: '11.5px' },
  '.cm-asm-hover-encoding': {
    color: 'var(--text-secondary)',
    fontSize: '11px',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    marginTop: '2px',
  },
});

/** The hover extension for one ISA definition. */
export function assemblyHover(config: AssemblerConfig): Extension {
  return [
    hoverTooltip((view, pos) => {
      const line = view.state.doc.lineAt(pos);
      const info = buildHoverInfo(config, view.state.doc.toString(), line.text, pos - line.from);
      if (info === null) return null;
      return {
        pos: line.from + info.token.from,
        end: line.from + info.token.to,
        create: () => ({ dom: createTooltipDom(info) }),
      };
    }),
    hoverTooltipTheme,
  ];
}