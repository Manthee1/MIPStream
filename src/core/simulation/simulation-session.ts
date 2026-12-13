/** @format */

import type { SimulationEngine } from "@/core/engine/engine";
import type { WordMemoryState } from "@/shared/manifests/word-memory";
import { RESET_PORT_ID } from "@/shared/manifests/register/logic";
import { PipelineOccupancy, STAGE_BUBBLE } from "./pipeline-occupancy";
import { applyLoadPlan } from "./program-loader";
import type { LoadPlan, LoadReport, SimulationStatus, SimulationTargets } from "./types";

/**
 * The execution control state machine (SIMULATOR_OVERVIEW §4), owning one
 * engine plus the currently loaded program. Framework-free — the Vue adapter
 * (`useSimulation`) drives continuous runs through `advance()` on its own
 * frame loop and mirrors state into Pinia.
 *
 * Halt semantics: after every executed cycle the PC (first `std.pc`) is
 * sampled; when it runs past the last loaded instruction word the session
 * reports `finished` instead of spinning forever. A dedicated `halt`
 * instruction extends this same controller-layer seam: when the word about
 * to execute is the ISA's `halt` encoding (derived by the loader onto the
 * plan — no opcode constant lives here), the session finishes just before
 * executing it, the natural terminator for programs that never run past
 * their last instruction (loops).
 *
 * Pipeline drain: a pipelined datapath (one or more settings-managed
 * boundary registers in the targets) still holds in-flight instructions
 * when the halt condition first fires — finishing immediately would
 * truncate their writebacks. The session therefore keeps clocking until
 * every boundary register's main output is 0 (the zeros the PC fetches
 * past the program ripple down as inert no-ops) before reporting
 * `finished`. Netlists without boundary registers drain trivially,
 * preserving the single-cycle behavior exactly: the halt word consumes
 * no cycle.
 *
 * Load attribution note: register-file and data-memory writes are hybrid
 * commits — sampled at the rising clock edge, never during the settle right
 * after loading. Load therefore presents instruction 0 computed but NOT
 * executed; its side-effects land on the first clock edge. Instruction k's
 * writeback commits on the edge entering cycle k+1, so final states and
 * cycle counts stay exact (one instruction per cycle for a single-cycle
 * datapath).
 *
 * Pipeline occupancy: when constructed with a stage count, the session also
 * records which instruction index sits in which stage — identity is
 * assigned at fetch (the PC, `>>> 2`, bounded by the plan's instruction
 * count) and every token advances one stage per executed cycle, so an
 * instruction the netlist never fetched can never appear. A boundary wall
 * whose synchronous `rst` input was asserted at an edge squashes the token
 * crossing into it (the platform's flush primitive). Stalls need no rule:
 * a held PC re-mints the same index. `advance()` batch runs advance the
 * occupancy inside the loop, so no fetch is ever missed between frames.
 */
export class SimulationSession {
    readonly engine: SimulationEngine;
    private readonly targets: SimulationTargets;
    private plan: LoadPlan | null = null;
    private statusValue: SimulationStatus = "unloaded";
    /** Per-stage instruction occupancy, null when the netlist tracks no pipeline. */
    private readonly occupancy: PipelineOccupancy | null;

    constructor(engine: SimulationEngine, targets: SimulationTargets, pipelineStages = 0) {
        this.engine = engine;
        this.targets = targets;
        this.occupancy = pipelineStages > 0 ? new PipelineOccupancy(pipelineStages) : null;
    }

    // ------------------------------------------------------------------ reads

    get status(): SimulationStatus {
        return this.statusValue;
    }

    get cycleCount(): number {
        return this.engine.cycleCount;
    }

    /** True when a program is loaded (paused, running or finished). */
    get hasProgram(): boolean {
        return this.plan !== null;
    }

    /** Scan targets the session was built from (imem/dmem/PC designators). */
    get simulationTargets(): SimulationTargets {
        return this.targets;
    }

    /**
     * Tracked pipeline occupancy: the instruction index sitting in each
     * stage (STAGE_BUBBLE = -1 for an empty or squashed slot), advanced once
     * per executed clock cycle. Empty when the session tracks no pipeline;
     * shorter than the UI's stage list when the architecture changed since
     * (readers treat missing stages as empty).
     */
    get stageOccupancy(): readonly number[] {
        return this.occupancy?.stages ?? [];
    }

    /** Source snapshots of the loaded editors — the restart staleness check. */
    get loadedSources(): Map<string, string> {
        return new Map((this.plan?.entries ?? []).map((entry) => [entry.editorId, entry.source]));
    }

    // --------------------------------------------------------------- controls

    /**
     * Load Program: reset the engine to a fresh state, write the plan's
     * images, settle, and pause at instruction 0. Refuses broken programs
     * (any assembler diagnostic) without touching the loaded session.
     */
    load(plan: LoadPlan): LoadReport {
        if (plan.assemblerDiagnostics.length > 0) {
            return { ok: false, loadErrors: [] };
        }

        this.engine.reset();
        const loadErrors = applyLoadPlan(this.engine, plan, this.targets);
        if (loadErrors.length > 0) {
            // Images failed to land on the freshly reset engine — no program
            // is loaded anymore.
            this.plan = null;
            this.statusValue = "unloaded";
            return { ok: false, loadErrors };
        }

        this.engine.settle();
        this.plan = plan;
        this.statusValue = "paused";
        // Fresh program: instruction 0 sits in the first stage, the pipe behind
        // it empty (the settle presents the fetch without executing it).
        this.occupancy?.reset(this.fetchIndex());
        return { ok: true, loadErrors: [] };
    }

    /**
     * Start Program: resume in place when paused, no-op when already
     * running. Otherwise (unloaded/stopped/finished) the stored plan is
     * re-loaded from scratch and run — the adapter builds a fresh plan and
     * calls `load()` first when the current source should be used.
     */
    start(): boolean {
        if (this.statusValue === "running") return true;
        if (this.statusValue === "paused") {
            this.statusValue = "running";
            return true;
        }
        if (this.plan === null) return false;
        if (!this.load(this.plan).ok) return false;
        this.statusValue = "running";
        return true;
    }

    /** Pause Program: only while running. */
    pause(): boolean {
        if (this.statusValue !== "running") return false;
        this.statusValue = "paused";
        return true;
    }

    /**
     * Stop Program: terminate the session. Registers, memory and the cycle
     * count are preserved for post-mortem inspection; only Load/Start/
     * Restart rebuild state.
     */
    stop(): boolean {
        if (this.statusValue === "unloaded" || this.statusValue === "stopped") return false;
        this.statusValue = "stopped";
        return true;
    }

    /**
     * Next Step: execute exactly one clock cycle while paused. Returns the
     * resulting status ("paused" or "finished"), or null when rejected.
     */
    step(): SimulationStatus | null {
        if (this.statusValue !== "paused") return null;
        this.tick();
        return this.statusValue;
    }

    /**
     * Restart Program: rewind to the *loaded* state — fresh registers and
     * memory, program images re-applied (reset recreates all module state),
     * PC 0, cycle 0, paused at instruction 0. Enabled whenever a program is
     * loaded; a freshly built plan may be passed to replace a stale one (the
     * adapter re-assembles when sources changed).
     */
    restart(freshPlan?: LoadPlan): boolean {
        if (this.plan === null) return false;
        if (this.statusValue === "unloaded" || this.statusValue === "stopped") return false;
        const report = this.load(freshPlan ?? this.plan);
        return report.ok;
    }

    /**
     * Batch execution for the adapter's frame loop: up to `cycles` clock
     * cycles, stopping early when the program halts. Returns the number of
     * cycles actually executed — a tick that finishes on the dedicated
     * halt word executes no cycle and is not counted.
     */
    advance(cycles: number): number {
        if (this.statusValue !== "running" || cycles <= 0) return 0;
        let executed = 0;
        while (executed < cycles && this.statusValue === "running") {
            const cyclesBefore = this.engine.cycleCount;
            this.tick();
            if (this.engine.cycleCount === cyclesBefore) break; // halt word — no cycle ran
            executed++;
        }
        return executed;
    }

    // ------------------------------------------------------------------ halt

    /** Executes one cycle and runs the halt checks. */
    private tick(): void {
        // Dedicated halt word: finish just BEFORE executing it — it decodes
        // to no-op control signals anyway, so no state ever changes. A
        // pipeline only finishes once its in-flight instructions drained.
        if (this.isHaltInstruction() && this.pipelineDrained()) {
            this.statusValue = "finished";
            return;
        }
        // Pre-edge: a wall's asserted `rst` squashes the token crossing it.
        const squashed = this.occupancy !== null ? this.flushedStages() : [];
        this.engine.step();
        if (this.occupancy !== null) {
            this.occupancy.advance(this.fetchIndex(), squashed);
        }
        if (this.isHalted() && this.pipelineDrained()) {
            this.statusValue = "finished";
        }
    }

    /**
     * Boundary stages receiving a squashed token at the upcoming edge: the
     * managed walls whose synchronous `rst` input is asserted right now.
     * Walls without a reset port (or with it unconnected, which binds to
     * the constant-zero rail) never squash.
     */
    private flushedStages(): number[] {
        const squashed: number[] = [];
        for (const wall of this.targets.boundaryRegisters) {
            if (wall.stageIndex < 0) continue;
            if (this.engine.getPortValue(wall.designator, RESET_PORT_ID) === 1) {
                squashed.push(wall.stageIndex + 1);
            }
        }
        return squashed;
    }

    /**
     * Instruction index at the fetch position (the instruction the current
     * PC will present to the first stage), or STAGE_BUBBLE when there is no
     * program / no PC or the PC ran past the program — never a fabricated
     * index.
     */
    private fetchIndex(): number {
        if (this.plan === null || this.targets.pcDesignator === null) return STAGE_BUBBLE;
        const pc = this.engine.getPortValue(this.targets.pcDesignator, "q");
        if (pc === null) return STAGE_BUBBLE;
        const index = pc >>> 2;
        return index < this.plan.instructionCount ? index : STAGE_BUBBLE;
    }

    /**
     * Pipeline drain: a halt condition may only end the session once no
     * boundary register still holds an instruction. Netlists without
     * managed boundary registers (single-cycle / generic datapaths) are
     * trivially drained — byte-identical legacy behavior. In a pipeline
     * the PC keeps advancing past the program while the pipe empties, and
     * the zeros it fetches (out-of-range imem reads read as 0) flush every
     * slot; the main output (port `q`) of each boundary register is the
     * instruction-word slot by the template convention.
     */
    private pipelineDrained(): boolean {
        for (const wall of this.targets.boundaryRegisters) {
            const value = this.engine.getPortValue(wall.designator, "q");
            if (value !== null && value !== 0) return false;
        }
        return true;
    }

    /**
     * Halt check: the PC (a byte address on the fixed 32-bit `std.pc`) ran
     * past the last loaded instruction word. A mapping-less plan (no
     * program, e.g. a generic netlist) never halts; an empty `.text` halts
     * on its first cycle.
     */
    private isHalted(): boolean {
        if (this.plan === null || this.plan.entries.length === 0) return false;
        if (this.plan.instructionCount === 0) return true;
        if (this.targets.pcDesignator === null) return false;
        const pc = this.engine.getPortValue(this.targets.pcDesignator, "q");
        if (pc === null) return false;
        return (pc >>> 2) >= this.plan.instructionCount;
    }

    /**
     * Halt-word check: the instruction about to execute is the ISA's
     * `halt` encoding. Reads the program image through the engine-owned
     * memory state (the same image Load wrote) from the first mapped
     * instruction memory, at the current PC.
     */
    private isHaltInstruction(): boolean {
        const plan = this.plan;
        if (plan === null || plan.haltWord === null || plan.entries.length === 0) return false;
        if (this.targets.pcDesignator === null) return false;
        const pc = this.engine.getPortValue(this.targets.pcDesignator, "q");
        if (pc === null || (pc >>> 2) >= plan.instructionCount) return false;
        const designator =
            plan.entries[0].imemImages.size > 0
                ? [...plan.entries[0].imemImages.keys()][0]
                : this.targets.instructionMemories[0];
        if (designator === undefined) return false;
        const memory = this.engine.getModuleState(designator) as WordMemoryState | undefined;
        if (memory === undefined) return false;
        return (memory.words[pc >>> 2] >>> 0) === plan.haltWord;
    }
}