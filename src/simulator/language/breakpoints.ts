/** @format */

import { RangeSetBuilder, StateEffect, StateField, type Extension } from '@codemirror/state';
import { EditorView, GutterMarker, gutter, type ViewUpdate } from '@codemirror/view';

/**
 * Editor line breakpoints (task -1792838400000-0 follow-up). The editor owns
 * the set of breakpoint lines in a `StateField` (the render source of
 * truth); the component bridges it to the store for the run loop. Gutter
 * click toggles a line by dispatching `toggleBreakpointLine`.
 */

/** Replaces the whole breakpoint set (store → editor bridge). */
export const setBreakpointLines = StateEffect.define<readonly number[]>();
/** Toggles a single 1-based line (gutter click → field). */
export const toggleBreakpointLine = StateEffect.define<number>();

/** Sorted set of 1-based breakpoint lines. */
export const breakpointLinesField = StateField.define<readonly number[]>({
  create: () => [],
  update(lines, transaction) {
    let next = lines;
    for (const effect of transaction.effects) {
      if (effect.is(setBreakpointLines)) {
        next = [...effect.value].sort((a, b) => a - b);
      } else if (effect.is(toggleBreakpointLine)) {
        next = toggleLine(next, effect.value);
      }
    }
    return next;
  },
});

/** Toggles a 1-based line in a sorted line list. Pure — headless-testable. */
export function toggleLine(lines: readonly number[], line: number): number[] {
  const has = lines.includes(line);
  const next = has ? lines.filter((existing) => existing !== line) : [...lines, line];
  return next.sort((a, b) => a - b);
}

/** The field as a plain extension for the support bundle. */
export function breakpointLines(): Extension {
  return breakpointLinesField;
}

/** One breakpoint dot in the gutter. */
class BreakpointMarker extends GutterMarker {
  elementClass = 'cm-breakpoint-marker';
  eq(): boolean {
    return true;
  }
  toDOM(): Node {
    const dot = document.createElement('span');
    dot.className = 'cm-breakpoint-dot';
    return dot;
  }
}

const breakpointGutterTheme = EditorView.theme({
  '.cm-breakpoint-marker .cm-breakpoint-dot': {
    display: 'inline-block',
    width: '8px',
    height: '8px',
    backgroundColor: 'var(--color-danger)',
    margin: '2px 4px',
  },
});

/**
 * A gutter showing a red dot on each breakpoint line. Clicking anywhere in
 * the gutter next to a line toggles its breakpoint (dispatch
 * `toggleBreakpointLine`; the component mirrors the field into the store
 * for the run loop).
 */
export function breakpointGutter(): Extension {
  return [
    breakpointGutterTheme,
    gutter({
      class: 'cm-breakpoint-gutter',
      initialSpacer: () => new BreakpointMarker(),
      lineMarkerChange: (update: ViewUpdate) =>
        update.startState.field(breakpointLinesField, false)
        !== update.state.field(breakpointLinesField, false),
      markers: (view) => {
        const builder = new RangeSetBuilder<BreakpointMarker>();
        for (const line of view.state.field(breakpointLinesField, false) ?? []) {
          if (line < 1 || line > view.state.doc.lines) continue;
          const lineInfo = view.state.doc.line(line);
          builder.add(lineInfo.from, lineInfo.from, new BreakpointMarker());
        }
        return builder.finish();
      },
      domEventHandlers: {
        mousedown(view, block, event) {
          if (!(event instanceof MouseEvent) || event.button !== 0) return false;
          const line = view.state.doc.lineAt(block.from).number;
          view.dispatch({ effects: toggleBreakpointLine.of(line) });
          return true;
        },
      },
    }),
  ];
}