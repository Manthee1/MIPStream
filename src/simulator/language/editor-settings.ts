/** @format */

import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { indentUnit } from '@codemirror/language';

/**
 * Editor settings plumbing (task -1792838400000-0 follow-up): a typed reader
 * + extension mapper so adding a settings row later is one entry in
 * `general-settings.ts` + one field here. No settings UI rows are added
 * yet — `readEditorSettings` falls back to the defaults for every missing
 * key.
 */

export interface EditorSettings {
  fontSize: number;
  tabSize: number;
  insertSpaces: boolean;
  wordWrap: boolean;
}

export const defaultEditorSettings: EditorSettings = {
  fontSize: 12.5,
  tabSize: 2,
  insertSpaces: true,
  wordWrap: false,
};

/** Reads editor settings from a flat settings record over the defaults. */
export function readEditorSettings(settings: Record<string, unknown>): EditorSettings {
  return {
    fontSize: typeof settings.editorFontSize === 'number' ? settings.editorFontSize : defaultEditorSettings.fontSize,
    tabSize: typeof settings.editorTabSize === 'number' ? settings.editorTabSize : defaultEditorSettings.tabSize,
    insertSpaces:
      typeof settings.editorInsertSpaces === 'boolean' ? settings.editorInsertSpaces : defaultEditorSettings.insertSpaces,
    wordWrap: typeof settings.editorWordWrap === 'boolean' ? settings.editorWordWrap : defaultEditorSettings.wordWrap,
  };
}

/** Maps editor settings onto CodeMirror extensions (the settings compartment). */
export function buildEditorSettings(settings: EditorSettings): Extension[] {
  return [
    EditorView.theme({
      '.cm-scroller': { fontSize: `${settings.fontSize}px` },
    }),
    indentUnit.of(settings.insertSpaces ? ' '.repeat(Math.max(1, settings.tabSize)) : '\t'),
    EditorState.tabSize.of(Math.max(1, settings.tabSize)),
    settings.wordWrap ? EditorView.lineWrapping : [],
  ];
}