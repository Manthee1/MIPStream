/** @format */

/**
 * Bit-range algebra for the ISA field editor's visual bit map (task -3709).
 * Pure functions over a field's `ranges: [start, end][]` — inclusive,
 * LSB-indexed segments that are disjoint *within* one field (overlap across
 * fields stays legal: that is how R/I/J formats coexist in one word).
 *
 * Every function returns fresh arrays (immutable API): the editor maps a
 * draft field's ranges through these and writes the normalized result back.
 */

/** Inclusive LSB-indexed bit segment (the model's `ranges` element). */
export type BitRange = [number, number];

/** Set of bit indices covered by well-formed ranges (inverted pairs ignored). */
export function bitsFromRanges(ranges: readonly BitRange[]): Set<number> {
  const bits = new Set<number>();
  for (const [start, end] of ranges) {
    if (start > end) continue;
    for (let bit = start; bit <= end; bit++) bits.add(bit);
  }
  return bits;
}

/** Disjoint sorted ranges covering exactly the given bits (runs of indices). */
export function rangesFromBits(bits: ReadonlySet<number>): BitRange[] {
  const sorted = [...bits].sort((a, b) => a - b);
  const ranges: BitRange[] = [];
  let start = -1;
  let previous = -2;
  for (const bit of sorted) {
    if (bit !== previous + 1) {
      if (start >= 0) ranges.push([start, previous]);
      start = bit;
    }
    previous = bit;
  }
  if (start >= 0) ranges.push([start, previous]);
  return ranges;
}

/**
 * Normalizes arbitrary ranges into disjoint, sorted, adjacent-merged
 * segments: overlaps inside one field collapse, unsorted input is ordered,
 * inverted pairs drop. Coverage semantics are unchanged.
 */
export function normalizeFieldRanges(ranges: readonly BitRange[]): BitRange[] {
  return rangesFromBits(bitsFromRanges(ranges));
}

/**
 * Sets one bit to `on` (drag painting passes the first cell's inverse state).
 * Returns the merged/split normalized result — adding a bit adjacent to a
 * segment grows it, removing a middle bit splits it.
 */
export function setRangeBit(ranges: readonly BitRange[], bit: number, on: boolean): BitRange[] {
  const bits = bitsFromRanges(ranges);
  if (on) bits.add(bit);
  else bits.delete(bit);
  return rangesFromBits(bits);
}

/** Toggles one bit (single-cell click). */
export function toggleRangeBit(ranges: readonly BitRange[], bit: number): BitRange[] {
  return setRangeBit(ranges, bit, !bitsFromRanges(ranges).has(bit));
}

/** Total covered width — the field's derived `bits` value. */
export function coveredBits(ranges: readonly BitRange[]): number {
  return bitsFromRanges(ranges).size;
}