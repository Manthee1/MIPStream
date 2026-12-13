/** @format */

/**
 * Standalone assembly-language support self-check: parser token styles, lint
 * diagnostic mapping, label scanning and the current-instruction highlight
 * fields (plain + stage-colored). Runs against the real MIPS preset with no
 * UI dependencies. Execute via `npm run language:check`.
 */

import { StringStream } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { MIPS_ASSEMBLER_CONFIG } from "@/config/isa-presets";
import { assemble } from "@/core/assembler";
import { buildAssemblyParser } from "./assembly-parser";
import { classifyLabels, findLabelDefinitions } from "./assembly-navigation";
import { resolveCompletionSlot } from "./operand-slots";
import { toCodeMirrorDiagnostic } from "./assembly-lint";
import {
    currentInstructionField,
    setCurrentInstructionLine,
    setStageInstructionLines,
    stageInstructionField,
} from "./instruction-highlight";
import { liveAssemblyField, setLiveAssembly } from "./live-assembly";
import { buildHoverInfo } from "./assembly-hover";
import { buildEncodingLines, formatWord } from "./encoding-gutter";
import { toggleLine } from "./breakpoints";
import { formatAssembly } from "./assembly-format";
import { readEditorSettings } from "./editor-settings";
import { ensureStageHighlightStyles, stageByInstruction, stageColor } from "@/shared/utils/stage-highlight";

/** Node process API — only the SSR-built smoke bundle actually executes it. */
declare const process: { exit(code?: number): void };

let failures = 0;

function report(pass: boolean, label: string, detail: string): void {
    if (!pass) failures++;
    console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass ? "" : `  ${detail}`}`);
}

function check(label: string, actual: unknown, expected: unknown): void {
    report(actual === expected, label, `(got ${String(actual)}, want ${String(expected)})`);
}

// ------------------------------------------------------------------ parser

const parser = buildAssemblyParser(MIPS_ASSEMBLER_CONFIG);

interface StyleToken {
    text: string;
    style: string;
}

/** Tokenizes one line through the stream parser (fresh per-line state). */
function tokenize(line: string): StyleToken[] {
    const stream = new StringStream(line, 4, 2);
    const state = parser.startState!(2);
    const tokens: StyleToken[] = [];
    while (!stream.eol()) {
        const from = stream.pos;
        const style = parser.token!(stream, state);
        if (stream.pos === from) stream.next(); // no-progress guard
        if (style !== null && stream.pos > from) {
            tokens.push({ text: line.slice(from, stream.pos), style });
        }
    }
    return tokens;
}

function checkTokens(label: string, line: string, expected: [string, string][]): void {
    const actual = tokenize(line).map((token) => [token.text, token.style] as [string, string]);
    const matches =
        actual.length === expected.length
        && actual.every(
            (token, index) => token[0] === expected[index][0] && token[1] === expected[index][1],
        );
    report(
        matches,
        `parser: ${label}`,
        `(got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`,
    );
}

checkTokens("mnemonic + register + label ref", "lw   $t0, value", [
    ["lw", "mnemonic"],
    ["$t0", "register"],
    [",", "punctuation"],
    ["value", "label"],
]);

checkTokens("label def + mnemonic on one line", "main: add $t1, $t1, $t0", [
    ["main:", "label"],
    ["add", "mnemonic"],
    ["$t1", "register"],
    [",", "punctuation"],
    ["$t1", "register"],
    [",", "punctuation"],
    ["$t0", "register"],
]);

checkTokens("data directive line", "value:  .word 7", [
    ["value:", "label"],
    [".word", "directive"],
    ["7", "number"],
]);

checkTokens("comment only", "# trailing note", [["# trailing note", "comment"]]);

checkTokens("semicolon comment + memory operand", "lw $t0, 4($t1) ; load", [
    ["lw", "mnemonic"],
    ["$t0", "register"],
    [",", "punctuation"],
    ["4", "number"],
    ["(", "punctuation"],
    ["$t1", "register"],
    [")", "punctuation"],
    ["; load", "comment"],
]);

checkTokens("unknown first word is not a mnemonic", "foo bar", [
    ["foo", "label"],
    ["bar", "label"],
]);

checkTokens("section directive", ".data", [[".data", "directive"]]);


// ------------------------------------------------------------------ labels

const PROGRAM = [
    ".data",
    "value:  .word 7",
    "result: .word 0",
    "",
    ".text",
    "main:",
    "    lw   $t0, value",
    "loop:",
    "    beq  $t0, $zero, done # exit",
    "done:",
    "    halt",
].join("\n");

const labels = findLabelDefinitions(PROGRAM);
check("labels: value → line 2", labels.get("value"), 2);
check("labels: result → line 3", labels.get("result"), 3);
check("labels: main → line 6", labels.get("main"), 6);
check("labels: loop → line 8", labels.get("loop"), 8);
check("labels: done → line 10", labels.get("done"), 10);
check(
    "labels: commented-out label is not a definition",
    findLabelDefinitions("add $t0, $t1, x # done:").has("done"),
    false,
);
check("labels: CRLF safe", findLabelDefinitions("main:\r\n    halt\r\n").get("main"), 1);
check(
    "labels: same-line label + instruction",
    findLabelDefinitions("loop: beq $t0, $zero, done").get("loop"),
    1,
);

// ------------------------------------------------------- lint diagnostic map

const badSource = "frob $t0\nadd $t1, $t1";
const bad = assemble(badSource, MIPS_ASSEMBLER_CONFIG);
check("assemble: bad source carries diagnostics", bad.diagnostics.length > 0, true);

const lintState = EditorState.create({ doc: badSource });
const mapped = bad.diagnostics.map((diag) => toCodeMirrorDiagnostic(lintState.doc, diag));
check("lint: first diagnostic maps to line 1", lintState.doc.lineAt(mapped[0].from).number, 1);
check(
    "lint: range covers the offending token",
    lintState.sliceDoc(mapped[0].from, mapped[0].to),
    "frob",
);
check("lint: later diagnostic maps to line 2", lintState.doc.lineAt(mapped[1].from).number, 2);
check(
    "lint: out-of-range line clamps to the last line",
    lintState.doc.lineAt(
        toCodeMirrorDiagnostic(lintState.doc, {
            code: "unknown-mnemonic",
            message: "x",
            line: 99,
            columnStart: 0,
            columnEnd: 3,
        }).from,
    ).number,
    2,
);

// -------------------------------------------- current-instruction highlight

const field = currentInstructionField;
let highlightState = EditorState.create({ doc: PROGRAM, extensions: [field] });
check("highlight: starts empty", highlightState.field(field).size, 0);

highlightState = highlightState.update({ effects: setCurrentInstructionLine.of(7) }).state;
check("highlight: marks exactly one line", highlightState.field(field).size, 1);
check(
    "highlight: marks the requested line",
    highlightState.field(field).iter().from,
    highlightState.doc.line(7).from,
);

// Typing above the highlighted instruction keeps the highlight on the same
// source line (the decoration maps through document changes).
highlightState = highlightState.update({ changes: { from: 0, insert: "; header\n" } }).state;
check(
    "highlight: survives edits above",
    highlightState.field(field).iter().from,
    highlightState.doc.line(8).from,
);

highlightState = highlightState.update({ effects: setCurrentInstructionLine.of(null) }).state;
check("highlight: null clears", highlightState.field(field).size, 0);

// --------------------------------------------- stage-colored highlight utils

// Deterministic colors: identical inputs, distinct stages, index wrap.
check("stage color: deterministic", stageColor(1, 5).accent, stageColor(1, 5).accent);
check("stage color: distinct stages differ", stageColor(0, 5).accent !== stageColor(1, 5).accent, true);
check("stage color: wraps at the count", stageColor(5, 5).accent, stageColor(0, 5).accent);
report(
    (() => {
        try {
            ensureStageHighlightStyles(5);
            return true;
        } catch {
            return false;
        }
    })(),
    "stage styles: headless no-op (no document)",
    "",
);

// Occupancy map: deepest stage wins a re-minted index, bubbles are skipped,
// the start-boundary skips pre-fetch stages.
const byIndex = stageByInstruction([3, 3, 1, -1, 2]);
check("occupancy: deepest stage wins a re-minted index", byIndex.get(3), 1);
check("occupancy: bubbles do not map", byIndex.size, 3);
check("occupancy: start boundary skips early stages", stageByInstruction([7, 7, 7], 1).get(7), 2);

// -------------------------------------------- stage instruction line field

const stagesField = stageInstructionField;
let stageState = EditorState.create({ doc: PROGRAM, extensions: [stagesField] });
check("stage highlight: starts empty", stageState.field(stagesField).size, 0);

stageState = stageState.update({
    effects: setStageInstructionLines.of([
        { line: 7, stageIndex: 0, label: "IF", name: "Instruction Fetch" },
        { line: 8, stageIndex: 3, label: "MEM", name: "Memory" },
    ]),
}).state;
check("stage highlight: marks each stage line", stageState.field(stagesField).size, 2);
check(
    "stage highlight: first mark position",
    stageState.field(stagesField).iter().from,
    stageState.doc.line(7).from,
);
check(
    "stage highlight: carries the stage shorthand",
    stageState.field(stagesField).iter().value?.spec.attributes["data-stage"],
    "IF",
);
check(
    "stage highlight: carries the stage tooltip",
    stageState.field(stagesField).iter().value?.spec.attributes.title,
    "Instruction Fetch",
);

// Out-of-range lines are filtered and a duplicated line deduplicates (the
// assembler emits at most one instruction per line, so only duplicate marks
// can collide — the later one wins).
stageState = stageState.update({
    effects: setStageInstructionLines.of([
        { line: 99, stageIndex: 0, label: "IF", name: "Instruction Fetch" },
        { line: 7, stageIndex: 1, label: "ID", name: "Instruction Decode" },
        { line: 7, stageIndex: 2, label: "EX", name: "Execute" },
    ]),
}).state;
check("stage highlight: invalid filtered, duplicate line deduped", stageState.field(stagesField).size, 1);
check(
    "stage highlight: dedupe keeps the later mark",
    stageState.field(stagesField).iter().value?.spec.attributes["data-stage"],
    "EX",
);

// Typing above the marked instructions keeps every mark on its line.
stageState = stageState.update({ changes: { from: 0, insert: "; header\n" } }).state;
check(
    "stage highlight: survives edits above",
    stageState.field(stagesField).iter().from,
    stageState.doc.line(8).from,
);

stageState = stageState.update({ effects: setStageInstructionLines.of([]) }).state;
check("stage highlight: empty clears", stageState.field(stagesField).size, 0);

// ---------------------------------------------------- live assembly field

const LIVE_DOC = ".text\n  add $t1, $t1, $t2\n";
const liveResult = assemble(LIVE_DOC, MIPS_ASSEMBLER_CONFIG);
let liveState = EditorState.create({ doc: LIVE_DOC, extensions: [liveAssemblyField] });
check("live assembly: starts null", liveState.field(liveAssemblyField) === null, true);

liveState = liveState.update({ effects: setLiveAssembly.of(liveResult) }).state;
check("live assembly: result lands", liveState.field(liveAssemblyField) === liveResult, true);
check("live assembly: carries the instruction count", liveState.field(liveAssemblyField)?.instructions.length, 1);

// Unrelated transactions keep the last result (the status bar and the
// encoding gutter must not blank between lint passes).
liveState = liveState.update({ changes: { from: 0, insert: "\n" } }).state;
check("live assembly: survives edits", liveState.field(liveAssemblyField) === liveResult, true);

// ------------------------------------------------ completion slot analysis

check("slot: empty line is statement", resolveCompletionSlot("", 0).kind, "statement");
check("slot: mnemonic prefix is statement", resolveCompletionSlot("  ad", 4).kind, "statement");
check("slot: label prefix carries mnemonic", resolveCompletionSlot("loop: ad", 8).mnemonic, "ad");
const spacedSlot = resolveCompletionSlot("add ", 4);
check("slot: space after mnemonic is operand", spacedSlot.kind, "operand");
check("slot: operand slot 0 without comma", spacedSlot.slotIndex, 0);
check("slot: comma advances the slot", resolveCompletionSlot("add $t1,", 8).slotIndex, 1);
check("slot: mnemonic is lowercased", resolveCompletionSlot("ADD $t1,", 8).mnemonic, "add");
check("slot: directive line keeps the directive mnemonic", resolveCompletionSlot(".word 1, ", 9).mnemonic, ".word");
check("slot: comment swallows the caret", resolveCompletionSlot("add $t1 ; hi", 9).kind, "comment");
check("slot: code before the comment still resolves", resolveCompletionSlot("add $t1 ; hi", 8).kind, "operand");

// ------------------------------------------------------------ label classes

const LABELS_DOC = ".data\nvalue: .word 1\n.text\nstart:\n  add $t1, $t2\nend:\n  halt\n";
check("labels: text section labels", classifyLabels(LABELS_DOC).text.join(","), "start,end");
check("labels: data section labels", classifyLabels(LABELS_DOC).data.join(","), "value");
const LABELS_DEFAULT = "early:\n  nop\n.data\nlater: .word 2\n";
check("labels: pre-directive defaults to text", classifyLabels(LABELS_DEFAULT).text.join(","), "early");
check("labels: pre-directive defaults to text (data)", classifyLabels(LABELS_DEFAULT).data.join(","), "later");

// ---------------------------------------------------------------- hover docs

const HOVER_DOC = ".data\nvalue: .word 5\n.text\nstart:\n  add $t0, $t1, $t2\n  beq $t0, $t1, start\n";
const hoverMnemonic = buildHoverInfo(MIPS_ASSEMBLER_CONFIG, HOVER_DOC, "  add $t0, $t1, $t2", 3);
check("hover: mnemonic title", hoverMnemonic?.title, "add");
check("hover: mnemonic template row", hoverMnemonic?.rows[0], "operands: rd, rs, rt");
check("hover: mnemonic encoding present", hoverMnemonic?.encoding !== undefined, true);
check("hover: register role", buildHoverInfo(MIPS_ASSEMBLER_CONFIG, HOVER_DOC, "  add $t0, $t1, $t2", 8)?.title.startsWith("$t0") ?? false, true);
check("hover: register documentation", (buildHoverInfo(MIPS_ASSEMBLER_CONFIG, HOVER_DOC, "  add $t0, $t1, $t2", 8)?.rows.length ?? 0) > 0, true);
check("hover: hex literal conversions", buildHoverInfo(MIPS_ASSEMBLER_CONFIG, HOVER_DOC, "  .word 0x10", 9)?.rows[0], "decimal 16");
check("hover: label definition line", buildHoverInfo(MIPS_ASSEMBLER_CONFIG, HOVER_DOC, "  beq $t0, $t1, start", 19)?.rows[0], "defined at line 4");
check("hover: directive documentation", buildHoverInfo(MIPS_ASSEMBLER_CONFIG, HOVER_DOC, "value: .word 5", 9)?.title, ".word");
check("hover: separator hovers nothing", buildHoverInfo(MIPS_ASSEMBLER_CONFIG, HOVER_DOC, "  add $t0, $t1", 10), null);
check("hover: operand identifier prefers labels", buildHoverInfo(MIPS_ASSEMBLER_CONFIG, HOVER_DOC, "  beq $t0, $t1, start", 19)?.title, "start — label");

// ---------------------------------------------------------- encoding gutter

const ENC_DOC = ".text\n  add $t1, $t1, $t2\n  foo $t0\n";
const encResult = assemble(ENC_DOC, MIPS_ASSEMBLER_CONFIG);
const encLines = buildEncodingLines(encResult, 3);
check("encoding: skips diagnostic lines", encLines.map((entry) => entry.line).join(","), "2");
check("encoding: formatWord pads to the word width", formatWord(0x1234, 8), "0x00001234");
check(
    "encoding: formatWord matches the live result",
    formatWord(encLines[0].word, 8),
    `0x${encLines[0].word.toString(16).toUpperCase().padStart(8, "0")}`,
);

// --------------------------------------------------------------- breakpoints

check("breakpoints: toggle adds", toggleLine([], 3).join(","), "3");
check("breakpoints: toggle removes", toggleLine([3], 3).join(","), "");
check("breakpoints: toggle sorts", toggleLine([5, 1], 3).join(","), "1,3,5");

// -------------------------------------------------------------------- format

check("format: instruction indentation + comma spacing", formatAssembly("add $t1,$t2,$t3"), "  add $t1, $t2, $t3");
check("format: label at column 0", formatAssembly("loop:\n  add $t1, $t2"), "loop:\n  add $t1, $t2");
check("format: directive at column 0", formatAssembly(".data\nx: .word 1,2"), ".data\nx: .word 1, 2");
check("format: comment separated", formatAssembly("add $t1, $t2 ; hi"), "  add $t1, $t2  ; hi");

// ----------------------------------------------------------------- settings

check("settings: defaults apply", readEditorSettings({}).fontSize, 12.5);
check("settings: overrides apply", readEditorSettings({ editorFontSize: 16, editorTabSize: 4 }).tabSize, 4);
check("settings: wrong type falls back", readEditorSettings({ editorFontSize: "big" }).fontSize, 12.5);
check("settings: insertSpaces toggles", readEditorSettings({ editorInsertSpaces: false }).insertSpaces, false);

// --------------------------------------------------------------------- exit

if (failures > 0) {
    console.log(`\n${failures} language check(s) FAILED`);
    process.exit(1);
}
console.log("\nAll language checks passed.");
