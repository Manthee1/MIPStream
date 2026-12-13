/** @format */

import { keymap } from '@codemirror/view';
import type { Extension } from '@codemirror/state';

/** The simulation control actions the editor hotkeys drive. */
export interface SimulationKeymapActions {
    load: () => boolean | void;
    start: () => boolean | void;
    pause: () => boolean | void;
    restart: () => boolean | void;
    step: () => boolean | void;
}

/**
 * Editor-scoped simulation hotkeys: F5 Start/Resume, F6 Pause, F7
 * Assemble+Load, F9 Restart, F10 Step — the same actions as the global
 * `useKeyboard` bindings, but bound INSIDE CodeMirror.
 *
 * The global bare-key handler skips text-entry targets, so with the caret in
 * the editor (a contentEditable) the window-level F5–F10 never fire — and an
 * unhandled F5 then falls through to the browser's page reload. These
 * bindings close that hole: while any editor panel has focus the hotkeys
 * stay alive and their browser defaults are suppressed.
 *
 * Actions are injected (never imported here) so the headless language rig
 * can build the support bundle without dragging Pinia/session state in.
 */
export function simulationKeymap(actions: SimulationKeymapActions): Extension {
    const consume = (action: () => boolean | void) => () => {
        void action();
        // Always consume: a failed load must not let F5 become a page reload.
        return true;
    };
    return keymap.of([
        { key: 'F5', run: consume(actions.start) },
        { key: 'F6', run: consume(actions.pause) },
        { key: 'F7', run: consume(actions.load) },
        { key: 'F9', run: consume(actions.restart) },
        { key: 'F10', run: consume(actions.step) },
    ]);
}