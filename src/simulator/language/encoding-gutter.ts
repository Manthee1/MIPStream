/** @format */

import { Compartment, RangeSetBuilder, type Extension } from '@codemirror/state';
import { EditorView, GutterMarker, gutter, type ViewUpdate } from '@codemirror/view';
import type { AssembleResult } from '@/core/assembler';
import { effectiveTotalBits, type AssemblerConfig } from '@/shared/types/isa';
import { liveAssemblyField } from './live-assembly';

/**
 * The machine-code lens (task -1792838400000-0 follow-up): a gutter column
 * showing the live-encoded instruction word in hex beside each source line
 * that assembled, fed by the single debounced `assemble()` pass
 * (`liveAssemblyField`). Lines with diagnostics show nothing — a failed
 * line's placeholder zero word would be misleading. Toggleable without
 * rebuilding the document state (the `encodingGutterEnabled` facet).
 */

/** One rendered gutter row: a source line and its encoded word. */
export interface EncodingLine {
  line: number;
  word: number;
}

/** Encoded word → padded hex at the configured ISA word width. */
export function formatWord(word: number, hexDigits: number): string {
  return `0x${word.toString(16).toUpperCase().padStart(hexDigits, '0')}`;
}

/**
 * The lines to annotate for one live-assembly result: every instruction
 * line (from `pcLineMap`) that did NOT produce a diagnostic. Pure —
 * headless-testable.
 */
export function buildEncodingLines(result: AssembleResult, lineCount: number): EncodingLine[] {
  const errorLines = new Set(result.diagnostics.map((diagnostic) => diagnostic.line));
  const lines: EncodingLine[] = [];
  for (let index = 0; index < result.pcLineMap.length; index++) {
    const line = result.pcLineMap[index];
    if (line < 1 || line > lineCount || errorLines.has(line)) continue;
    lines.push({ line, word: result.instructions[index] });
  }
  return lines;
}

/** Toggle compartment — off removes the whole gutter, without rebuilding the doc. */
const encodingGutterCompartment = new Compartment();

/** One gutter marker: the padded hex word text. */
class EncodingMarker extends GutterMarker {
  elementClass = 'cm-encoding-marker';
  constructor(readonly text: string) {
    super();
  }
  eq(other: GutterMarker): boolean {
    return other instanceof EncodingMarker && other.text === this.text;
  }
  toDOM(): Node {
    const span = document.createElement('span');
    span.textContent = this.text;
    return span;
  }
}

/** The gutter chrome — theme variables, jagged, monospace, muted. */
const encodingGutterTheme = EditorView.theme({
  '.cm-encoding-gutter .cm-encoding-marker': {
    color: 'var(--text-secondary)',
    fontSize: '10.5px',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    padding: '0 6px 0 2px',
  },
  '.cm-encoding-gutter': {
    backgroundColor: 'var(--bg-surface)',
  },
});

/** The actual gutter extension for one ISA definition. */
function gutterExtension(config: AssemblerConfig): Extension {
  const hexDigits = Math.ceil(effectiveTotalBits(config) / 4);
  return [
    encodingGutterTheme,
    gutter({
      class: 'cm-encoding-gutter',
      initialSpacer: () => new EncodingMarker('0'.repeat(hexDigits)),
      lineMarkerChange: (update: ViewUpdate) =>
        update.startState.field(liveAssemblyField, false) !== update.state.field(liveAssemblyField, false),
      markers: (view) => {
        const builder = new RangeSetBuilder<EncodingMarker>();
        const result = view.state.field(liveAssemblyField, false);
        if (result === null || result === undefined) return builder.finish();
        for (const entry of buildEncodingLines(result, view.state.doc.lines)) {
          const lineInfo = view.state.doc.line(entry.line);
          builder.add(lineInfo.from, lineInfo.from, new EncodingMarker(formatWord(entry.word, hexDigits)));
        }
        return builder.finish();
      },
    }),
  ];
}

/** The encoding gutter extension for one ISA definition. */
export function encodingGutter(config: AssemblerConfig): Extension {
  return encodingGutterCompartment.of(gutterExtension(config));
}

/** Show/hide the machine-code column without rebuilding the document state. */
export function setEncodingGutterEnabled(view: EditorView, enabled: boolean, config: AssemblerConfig): void {
  view.dispatch({
    effects: encodingGutterCompartment.reconfigure(enabled ? gutterExtension(config) : []),
  });
}