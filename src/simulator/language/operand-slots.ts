/** @format */

/**
 * Statement-slot analysis for the ISA-driven completion source (task
 * -1792838400000-0 follow-up): where is the caret — statement position
 * (mnemonic/directive territory), an operand slot (which one), or inside a
 * comment (no completions)? Pure and headless-testable; the completion
 * source maps the slot onto kind-aware option sets.
 */

export interface CompletionSlot {
    /** Caret position class within the statement line. */
    kind: "statement" | "operand" | "comment";
    /**
     * Lowercased first code token after an optional `label:` definition —
     * the statement mnemonic or directive (".word"), or null before any
     * token exists.
     */
    mnemonic: string | null;
    /** 0-based operand slot index at the caret (valid for "operand"). */
    slotIndex: number;
}

/**
 * Resolves the caret's completion slot on one statement line. Commas before
 * the caret count operand slots; a caret past a completed mnemonic (space
 * typed, no comma yet) sits in operand slot 0; a caret inside a `;`/`#`
 * comment completes nothing.
 */
export function resolveCompletionSlot(lineText: string, caretColumn: number): CompletionSlot {
    // Comments swallow the caret — nothing to complete.
    const commentStart = lineText.search(/[;#]/);
    if (commentStart !== -1 && caretColumn > commentStart) {
        return { kind: "comment", mnemonic: null, slotIndex: -1 };
    }
    const code = commentStart === -1 ? lineText : lineText.slice(0, commentStart);
    const before = code.slice(0, caretColumn);
    const trimmed = before.trim();
    const tokens = trimmed.length === 0 ? [] : trimmed.split(/\s+/);

    // A leading `label:` definition is not the statement mnemonic.
    let mnemonicIndex = 0;
    if (tokens[0] !== undefined && /^[A-Za-z_]\w*:$/.test(tokens[0])) mnemonicIndex = 1;
    const mnemonic = tokens[mnemonicIndex]?.toLowerCase() ?? null;

    // Commas before the caret count operand slots ("add $t1," → slot 1).
    const slotIndex = (before.match(/,/g) ?? []).length;

    // Statement territory: no comma yet, nothing beyond (an optional label
    // definition and) the first code word, and the caret is not past a
    // completed mnemonic ("add " — a space after the mnemonic starts
    // operand slot 0).
    const startsOperand = /\s$/.test(before) && mnemonic !== null;
    if (slotIndex === 0 && tokens.length <= mnemonicIndex + 1 && !startsOperand) {
        return { kind: "statement", mnemonic, slotIndex: 0 };
    }
    return { kind: "operand", mnemonic, slotIndex };
}