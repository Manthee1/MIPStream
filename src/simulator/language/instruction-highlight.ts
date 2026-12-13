/** @format */

import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';

/** Marks the 1-based source line of the currently executing instruction (null clears). */
export const setCurrentInstructionLine = StateEffect.define<number | null>();

const activeInstructionLine = Decoration.line({ class: 'cm-current-instruction' });
/**
 * Current-instruction highlight (task -0): a StateField holding one line
 * decoration. The editor component derives the line (live PC → instruction
 * index → the load-time `pcLineMap`) and dispatches the effect; the field
 * maps the decoration across document edits so typing keeps the highlight
 * on the right line.
 *
 * Exposed as a named field (typed for headless tests) — the same instance is
 * safely shared by every editor state that installs it.
 */
export const currentInstructionField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    let next = decorations.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setCurrentInstructionLine)) continue;
      const line = effect.value;
      const doc = transaction.state.doc;
      if (line === null || line < 1 || line > doc.lines) {
        next = Decoration.none;
      } else {
        next = Decoration.set([activeInstructionLine.range(doc.line(line).from)]);
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The field as a plain extension for the support bundle. */
export function currentInstructionHighlight(): Extension {
  return currentInstructionField;
}

// ------------------------------------------------------- stage line marks

/** One stage-colored mark: the 1-based source line and the stage holding it. */
export interface StageLineMark {
  /** 1-based source line of the instruction. */
  line: number;
  stageIndex: number;
  /** Stage shorthand rendered in the line-end pill (e.g. "EX"). */
  label: string;
  /** Full stage name for the pill's tooltip. */
  name: string;
}

/**
 * Replaces every stage-colored current-instruction line at once (empty
 * clears). Marks for the same line deduplicate — the later one wins.
 */
export const setStageInstructionLines = StateEffect.define<readonly StageLineMark[]>();

const stageLineDecoration = (mark: StageLineMark): Decoration =>
  Decoration.line({
    class: `cm-stage-line cm-stage-line-${mark.stageIndex}`,
    attributes: { 'data-stage': mark.label, title: mark.name },
  });

/**
 * Stage-colored current-instruction highlight (task -2975): one line
 * decoration per pipeline stage, class `cm-stage-line-<stage>` plus the
 * stage shorthand on `data-stage` (rendered as a semi-transparent pill at
 * the line's right end by the CSS generated in
 * src/shared/utils/stage-highlight). Same mapping guarantees as the plain
 * field above: decorations follow document edits so typing keeps every mark
 * on its instruction's line. The assembler emits at most one instruction per
 * source line, so a line can only carry one stage; duplicate marks dedupe.
 *
 * Exposed as a named field (typed for headless tests) — the module-level
 * instance is safely shared by every editor state that installs it.
 */
export const stageInstructionField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    let next = decorations.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setStageInstructionLines)) continue;
      const doc = transaction.state.doc;
      const markByLine = new Map<number, StageLineMark>();
      for (const mark of effect.value) {
        if (mark.line < 1 || mark.line > doc.lines) continue;
        markByLine.set(mark.line, mark);
      }
      const ranges = [...markByLine.values()]
        .sort((a, b) => a.line - b.line)
        .map((mark) => stageLineDecoration(mark).range(doc.line(mark.line).from));
      next = Decoration.set(ranges, true);
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The field as a plain extension for the support bundle. */
export function stageInstructionHighlight(): Extension {
  return stageInstructionField;
}

