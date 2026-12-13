/** @format */

import { StateEffect, StateField, type Extension } from '@codemirror/state';
import type { AssembleResult } from '@/core/assembler';

/**
 * The single live-assembly pass (task -1792838400000-0 follow-up). The
 * debounced linter in `assembly-lint.ts` runs `assemble()` once per edit;
 * instead of throwing the result away after extracting diagnostics, it
 * lands the whole `AssembleResult` here — the status bar (assemble
 * verdict, instruction/byte counts), the encoding gutter (word hex per
 * line) and any future consumer all read the same pass. One assemble per
 * edit, never one per consumer.
 */
export const setLiveAssembly = StateEffect.define<AssembleResult>();

/**
 * The last live-assembly result (null until the first debounced pass
 * lands). Exposed as a named field (typed for headless tests) — the
 * module-level instance is safely shared by every editor state that
 * installs it.
 */
export const liveAssemblyField = StateField.define<AssembleResult | null>({
    create: () => null,
    update(value, transaction) {
        for (const effect of transaction.effects) {
            if (effect.is(setLiveAssembly)) return effect.value;
        }
        return value;
    },
});

/** The field as a plain extension for the support bundle. */
export function liveAssembly(): Extension {
    return liveAssemblyField;
}