/** @format */

/**
 * Standalone self-check for the bit-range algebra behind the ISA field
 * editor's visual bit map (task -3709). Pure data in/out — no UI
 * dependencies. Execute via `npm run bit-ranges:check`.
 */

import {
  bitsFromRanges,
  coveredBits,
  normalizeFieldRanges,
  rangesFromBits,
  setRangeBit,
  toggleRangeBit,
} from "./bit-ranges";

/** Node process API — only the SSR-built smoke bundle actually executes it. */
declare const process: { exit(code?: number): void };

let failures = 0;

function report(pass: boolean, label: string, detail: string): void {
    if (!pass) failures++;
    console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass ? "" : `  ${detail}`}`);
}

/** Deep-compares arrays of ranges (JSON-stable, tuples are arrays). */
function checkRanges(label: string, actual: [number, number][], expected: [number, number][]): void {
    const same =
        actual.length === expected.length &&
        actual.every((range, index) => range[0] === expected[index][0] && range[1] === expected[index][1]);
    report(same, label, `(got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`);
}

function check(label: string, actual: unknown, expected: unknown): void {
    report(actual === expected, label, `(got ${String(actual)}, want ${String(expected)})`);
}

// ------------------------------------------------------------- set ⇄ ranges

checkRanges(
    "rangesFromBits: empty set",
    rangesFromBits(new Set<number>()),
    [],
);
checkRanges("rangesFromBits: contiguous run", rangesFromBits(new Set([26, 27, 28, 29, 30, 31])), [[26, 31]]);
checkRanges("rangesFromBits: split segments", rangesFromBits(new Set([0, 1, 2, 3, 8, 9, 10, 11])), [
    [0, 3],
    [8, 11],
]);
checkRanges("rangesFromBits: single bits", rangesFromBits(new Set([5, 31])), [
    [5, 5],
    [31, 31],
]);

check("bitsFromRanges: MIPS opcode", [...bitsFromRanges([[26, 31]])].join(","), "26,27,28,29,30,31");
check("bitsFromRanges: multi-range", bitsFromRanges([[0, 3], [8, 11]]).size, 8);
check("bitsFromRanges: inverted pair ignored", bitsFromRanges([[10, 8]]).size, 0);
check(
    "bitsFromRanges ⇄ rangesFromBits round-trip",
    JSON.stringify(rangesFromBits(bitsFromRanges([[0, 3], [8, 11], [16, 18]]))),
    JSON.stringify([
        [0, 3],
        [8, 11],
        [16, 18],
    ]),
);

// ------------------------------------------------------------------ toggling

checkRanges("toggle on empty → single-bit segment", toggleRangeBit([], 3), [[3, 3]]);
checkRanges("toggle adjacent bit merges forward", toggleRangeBit([[0, 3]], 4), [[0, 4]]);
checkRanges("toggle adjacent bit merges backward", toggleRangeBit([[4, 7]], 3), [[3, 7]]);
checkRanges("toggle end bit trims the segment", toggleRangeBit([[0, 3]], 3), [[0, 2]]);
checkRanges("toggle middle bit splits the segment", toggleRangeBit([[0, 3]], 1), [
    [0, 0],
    [2, 3],
]);
checkRanges("toggle fills a gap between segments", toggleRangeBit([[0, 3], [8, 11]], 6), [
    [0, 3],
    [6, 6],
    [8, 11],
]);
checkRanges("setRangeBit is idempotent when already on", setRangeBit([[0, 3]], 2, true), [[0, 3]]);
checkRanges("setRangeBit is idempotent when already off", setRangeBit([[0, 3]], 9, false), [[0, 3]]);

// Painting a 4-bit gap merges both sides into one segment (drag behaviour).
{
    let ranges: [number, number][] = [[0, 3], [8, 11]];
    for (const bit of [4, 5, 6, 7]) ranges = setRangeBit(ranges, bit, true);
    checkRanges("painting a gap bridges the segments", ranges, [[0, 11]]);
}

// ------------------------------------------------------------- normalization

checkRanges("normalize: overlap collapses", normalizeFieldRanges([[0, 5], [3, 8]]), [[0, 8]]);
checkRanges("normalize: adjacent merge", normalizeFieldRanges([[0, 3], [4, 7]]), [[0, 7]]);
checkRanges("normalize: unsorted input ordered", normalizeFieldRanges([[5, 7], [0, 2]]), [
    [0, 2],
    [5, 7],
]);
checkRanges("normalize: inverted pair dropped", normalizeFieldRanges([[10, 8], [0, 1]]), [[0, 1]]);
checkRanges("normalize: duplicates collapse", normalizeFieldRanges([[2, 4], [2, 4]]), [[2, 4]]);
checkRanges("normalize: empty", normalizeFieldRanges([]), []);

// ------------------------------------------------------------------- widths

check("coveredBits: multi-range field", coveredBits([[0, 3], [8, 11]]), 8);
check("coveredBits: empty field", coveredBits([]), 0);
check("coveredBits: single bit", coveredBits([[5, 5]]), 1);

console.log("");
if (failures > 0) {
    console.error(`${failures} bit-ranges check(s) FAILED.`);
    process.exit(1);
}
console.log("All bit-ranges checks passed.");