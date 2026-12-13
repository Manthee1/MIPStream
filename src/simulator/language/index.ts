/** @format */

import type { Extension } from '@codemirror/state';
import type { AssemblerConfig } from '@/shared/types/isa';
import { assemblyLanguage } from './assembly-parser';
import { assemblyHighlighting } from './assembly-highlight';
import { assemblyLinter } from './assembly-lint';
import { assemblyCompletions } from './assembly-completions';
import { assemblyGoToDefinition } from './assembly-navigation';
import { currentInstructionHighlight, stageInstructionHighlight } from './instruction-highlight';
import { simulationKeymap, type SimulationKeymapActions } from './simulation-keymap';
import { liveAssembly } from './live-assembly';
import { assemblyHover } from './assembly-hover';
import { encodingGutter } from './encoding-gutter';
import { breakpointGutter, breakpointLines } from './breakpoints';
import { assemblyFormatting } from './assembly-format';

export { setCurrentInstructionLine, setStageInstructionLines, type StageLineMark } from './instruction-highlight';
export { findLabelDefinitions, classifyLabels } from './assembly-navigation';
export { type SimulationKeymapActions } from './simulation-keymap';
export { liveAssemblyField, setLiveAssembly } from './live-assembly';
export { buildHoverInfo } from './assembly-hover';
export { buildEncodingLines, formatWord, setEncodingGutterEnabled } from './encoding-gutter';
export { breakpointLinesField, setBreakpointLines, toggleBreakpointLine, toggleLine } from './breakpoints';
export { formatAssembly } from './assembly-format';
export { buildEditorSettings, defaultEditorSettings, readEditorSettings, type EditorSettings } from './editor-settings';

/**
 * The full assembly editor support bundle for one ISA definition: ISA-driven
 * syntax highlighting, live inline lint, autocomplete, Ctrl/⌘+Click
 * go-to-definition, hover documentation, the machine-code encoding gutter,
 * line breakpoints, the current-instruction line highlight and its
 * stage-colored multi-line sibling — plus the editor-scoped simulation
 * hotkeys (F5–F10) when actions are injected.
 *
 * Attached through `useCodeMirror`'s support compartment — swapping the ISA
 * (a settings commit) reconfigures the bundle in place without rebuilding
 * the document state.
 */
export function buildAssemblySupport(
    config: AssemblerConfig,
    simulationActions?: SimulationKeymapActions,
): Extension[] {
  return [
    assemblyLanguage(config),
    assemblyHighlighting,
    assemblyLinter(config),
    liveAssembly(),
    encodingGutter(config),
    breakpointGutter(),
    breakpointLines(),
    assemblyCompletions(config),
    assemblyHover(config),
    assemblyGoToDefinition(),
    assemblyFormatting(),
    currentInstructionHighlight(),
    stageInstructionHighlight(),
    // Editor-scoped F5–F10 simulation hotkeys — injected (not imported) so
    // the headless language rig builds this bundle without Pinia state.
    ...(simulationActions ? [simulationKeymap(simulationActions)] : []),
  ];
}

