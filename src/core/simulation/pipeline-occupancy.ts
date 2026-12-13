/** @format */

/**
 * Tracked pipeline occupancy — the "snake" behind the stage instruction
 * visualizer (task -2551): the instruction index sitting in each pipeline
 * stage, advanced once per executed clock cycle by `SimulationSession`.
 *
 * Occupancy is bookkeeping, never inference: identity is assigned once, at
 * fetch (the PC mapped through the load-time program), and every token then
 * moves exactly one stage per cycle — the textbook pipeline model (the
 * instruction fetched in cycle c occupies stage j in cycle c+j) the golden
 * pipeline rig already asserts. An instruction that was never fetched can
 * therefore never appear, duplicate instructions are exact, and a branch
 * redirect simply changes what is minted next (delay-slot datapaths show the
 * slots flowing — truthfully).
 *
 * Flushes: the platform's squash primitive is a boundary register's
 * synchronous `rst` input. A token crossing into a wall whose `rst` was
 * asserted at the edge becomes a bubble (-1). Stalls need no rule of their
 * own: a held PC re-mints the same index, which is exactly the stalled
 * display (the instruction stays in IF and ID).
 *
 * Pure TS — no Vue, no engine dependency. The session feeds it two facts per
 * edge: the instruction at the (post-edge) PC, and the boundary stages that
 * were reset.
 */

/** Occupant value for an empty stage (no instruction / squashed slot). */
export const STAGE_BUBBLE = -1;

/** Stages that receive a squashed token (shared empty, the common case). */
const NO_SQUASHED_STAGES: readonly number[] = [];

/** One tracked pipeline. Fixed size — the session rebuilds on stage edits. */
export class PipelineOccupancy {
    /** Instruction index per stage (STAGE_BUBBLE when empty). Mutated in place. */
    private readonly slots: number[];

    constructor(stageCount: number) {
        this.slots = new Array<number>(Math.max(0, stageCount)).fill(STAGE_BUBBLE);
    }

    /** Occupant per stage, in stage order (read-only view of the live array). */
    get stages(): readonly number[] {
        return this.slots;
    }

    /**
     * Rewind to a freshly loaded program: instruction `fetchIndex` sits in
     * the first stage, every other stage empty.
     */
    public reset(fetchIndex: number): void {
        if (this.slots.length === 0) return;
        this.slots.fill(STAGE_BUBBLE);
        this.slots[0] = fetchIndex;
    }

    /**
     * Applies one clock edge: every token advances one stage (oldest first,
     * so a bubble never overwrites a token that still has to move), a fresh
     * token enters the first stage, and the stages listed in
     * `squashedStages` — boundary stages whose wall was reset — become
     * bubbles.
     */
    public advance(fetchIndex: number, squashedStages: readonly number[] = NO_SQUASHED_STAGES): void {
        const slots = this.slots;
        for (let i = slots.length - 1; i >= 1; i -= 1) {
            slots[i] = slots[i - 1];
        }
        if (slots.length > 0) slots[0] = fetchIndex;
        for (let i = 0; i < squashedStages.length; i += 1) {
            const stage = squashedStages[i];
            if (stage >= 1 && stage < slots.length) slots[stage] = STAGE_BUBBLE;
        }
    }
}
