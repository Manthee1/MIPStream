/** @format */

/**
 * Stage-colored current-instruction highlighting (task -2975): the shared,
 * deterministic color and lookup helpers behind three synchronized surfaces
 * — the code editor's line decorations, the instruction-memory table rows
 * and the stage instruction bar.
 *
 * Determinism: stage i of N gets hue `round(i / N · 360)` — an even
 * hue-wheel distribution computed from nothing but the stage's position, so
 * every consumer and every reload derives the identical color. The wash
 * alpha is chosen once to read on both the light and the dark theme.
 *
 * The classes themselves are generated CSS: CodeMirror themes are static
 * objects while the pipeline stage count is user configuration, so
 * `ensureStageHighlightStyles` injects one style element with a rule per
 * stage (idempotent, regenerated when the count changes).
 */

/** One stage's derived color pair. */
export interface StageColorSet {
    /** Translucent wash for line/row backgrounds (alpha reads on both themes). */
    background: string;
    /** Opaque edge color (inset markers, the visualizer bar's cell edge, pill text). */
    accent: string;
    /** Pill wash — a touch stronger than the line wash, still translucent. */
    mark: string;
    /** Pill border — semi-transparent accent. */
    markBorder: string;
}

/**
 * Deterministic color of stage `stageIndex` within `stageCount` stages.
 * Indices at or past the count wrap (defensive — stale occupancy).
 */
export function stageColor(stageIndex: number, stageCount: number): StageColorSet {
    const count = Math.max(1, Math.floor(stageCount));
    const hue = Math.round(((stageIndex / count) % 1) * 360) % 360;
    return {
        background: `hsla(${hue}, 65%, 55%, 0.16)`,
        accent: `hsl(${hue}, 65%, 50%)`,
        mark: `hsla(${hue}, 65%, 55%, 0.28)`,
        markBorder: `hsla(${hue}, 65%, 50%, 0.55)`,
    };
}

/**
 * Maps live pipeline occupancy to the stage currently holding each
 * instruction index. Stages before `fromStage` (the `startStageBoundary`
 * convention — pre-fetch work, no identity) are skipped, and the deepest
 * stage wins when an index sits in several (a held PC re-mints the stalled
 * instruction, so it legitimately occupies IF and ID at once).
 */
export function stageByInstruction(occupancy: readonly number[], fromStage = 0): Map<number, number> {
    const stages = new Map<number, number>();
    for (let stage = Math.max(0, fromStage); stage < occupancy.length; stage += 1) {
        const index = occupancy[stage];
        if (index < 0) continue; // empty / squashed slot
        stages.set(index, stage);
    }
    return stages;
}

/** Id of the generated stylesheet (one per app). */
const STYLE_ELEMENT_ID = "mipstream-stage-highlight-styles";

/** Stage count the stylesheet was last generated for. */
let generatedStageCount = -1;

/** Shared box look of the stage shorthand pill (editor line-end + table cell). */
const MARK_BOX_CSS =
    "padding: 0 5px; border: 1px solid; font-size: 10px; line-height: 16px;"
    + ' font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;'
    + " text-transform: uppercase; letter-spacing: 0.05em;";

/**
 * Ensures the `.cm-stage-line-N` (CodeMirror line), `.mipstream-stage-row-N`
 * (instruction memory table row) and `.mipstream-stage-mark-N` (stage
 * shorthand pill) CSS exists for `stageCount` stages — the editor's pill
 * renders as a floated `::after` carrying the `data-stage` attribute, the
 * table's as a real span. No-op without a DOM (headless rigs) and when the
 * count is unchanged.
 */
export function ensureStageHighlightStyles(stageCount: number): void {
    if (typeof document === "undefined") return;
    const count = Math.max(0, Math.floor(stageCount));
    if (count === generatedStageCount) return;

    let style = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
    if (style === null) {
        style = document.createElement("style");
        style.id = STYLE_ELEMENT_ID;
        document.head.append(style);
    }

    const rules: string[] = [
        `.cm-stage-line::after { content: attr(data-stage); float: right; margin-left: 16px; ${MARK_BOX_CSS} }`,
        `.mipstream-stage-mark { display: inline-block; ${MARK_BOX_CSS} }`,
    ];
    for (let index = 0; index < count; index += 1) {
        const { background, accent, mark, markBorder } = stageColor(index, count);
        rules.push(
            `.cm-stage-line-${index} { background-color: ${background}; box-shadow: inset 2px 0 0 ${accent}; }`,
            `.cm-stage-line-${index}::after { background-color: ${mark}; color: ${accent}; border-color: ${markBorder}; }`,
            `.mipstream-stage-row-${index} > td { background-color: ${background}; }`,
            `.mipstream-stage-row-${index} > td:first-child { box-shadow: inset 2px 0 0 ${accent}; }`,
            `.mipstream-stage-mark-${index} { background-color: ${mark}; color: ${accent}; border-color: ${markBorder}; }`,
        );
    }
    style.textContent = rules.join("\n");
    generatedStageCount = count;
}
