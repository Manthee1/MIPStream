/** @format */

import { defineStore } from "pinia";
import type { EditorDiagnostic, SimulationStatus } from "@/core/simulation/types";

/** Load-time snapshot of one mapped editor's program (UI-facing bookkeeping). */
export interface LoadedProgramSnapshot {
    /** Instruction index → 1-based source line (the assembler's `pcLineMap`). */
    pcLineMap: number[];
    /** Source lines at load time (index by `line - 1`; LF-normalized). */
    sourceLines: string[];
}

/**
 * Load-time bookkeeping for one instruction memory's program: the sanitized
 * source line and its number per instruction word (the panel's Code/Line
 * columns) and whether the fetch stream reads this memory (its rows
 * stage-highlight).
 */
export interface LoadedMemoryProgram {
    /** Sanitized code text per instruction index ("" when the line is gone). */
    code: string[];
    /** 1-based source line number per instruction index (0 when unmapped). */
    lineNumbers: number[];
    /**
     * True when this memory is one of the first mapping entry's targets —
     * the halt-detection convention's primary program, the one the tracked
     * pipeline occupancy indexes. Only primary memories highlight stages.
     */
    primary: boolean;
}

/**
 * Reactive mirror of the simulation session for the UI. The session (and its
 * engine's `Uint32Array` signal buffer) intentionally lives OUTSIDE this
 * store in `useSimulation` — Pinia reactivity must never wrap the hot path.
 */
export const useSimulationStore = defineStore("simulation", {
  state: () => ({
    /**
     * Control state machine status (SIMULATOR_OVERVIEW §4): `unloaded` is
     * the ground state, `finished` is the automatic halt state (the PC ran
     * past the last assembled instruction).
     */
    status: "unloaded" as SimulationStatus,
    /** Completed master clock cycles. */
    cycleCount: 0,
    /**
     * Instruction index per pipeline stage (`-1` = empty/squashed slot),
     * mirrored from the session alongside the cycle count — the data source
     * of the stage-colored current-instruction highlights. Empty when the
     * netlist tracks no pipeline. Always a defensive copy: the session
     * mutates its own slots in place.
     */
    stageOccupancy: [] as number[],
    /** Target clock frequency for continuous run (cycles per second). */
    speed: 8,
    /** Human-readable compile diagnostics from the last engine compilation. */
    compileErrors: [] as string[],
    compileWarnings: [] as string[],
    /** Load-stage errors from the last program load (mapping/capacity). */
    loadErrors: [] as string[],
    /**
     * Editor-attributed assembler diagnostics from the last program load
     * (line + column range — the CodeMirror lint contract). Each editor's
     * strip shows its own rows first, the other mapped editors' grouped.
     */
    assemblerDiagnostics: [] as EditorDiagnostic[],
    /**
     * Per-editor snapshot of every successfully loaded program (mapping
     * order — the first entry is the halt-detection convention's primary
     * program). Drives the current-instruction highlight and the stage
     * instruction visualizer; empty when nothing is loaded.
     */
    loadedPrograms: {} as Record<string, LoadedProgramSnapshot>,
    /**
     * Per-instruction-memory program attribution from the last successful
     * load (designator → sanitized code lines + fetch-stream flag). Drives
     * the instruction memory panel's Code column and stage highlighting;
     * cleared with the program on architecture edits.
     */
    loadedMemoryPrograms: {} as Record<string, LoadedMemoryProgram>,
    /** Cycle the program finished at, or null — set once per run. */
    haltedAtCycle: null as number | null,
    /**
     * Per-editor breakpoint lines (1-based, sorted) — in-memory editor UI
     * state. The run loop resolves them to instruction indices through the
     * fetch-stream program's `pcLineMap`; the editor's gutter is the render
     * source of truth and mirrors into this store.
     */
    breakpoints: {} as Record<string, number[]>,
  }),

  actions: {
    setStatus(status: SimulationStatus) {
      this.status = status;
    },

    setCycleCount(count: number) {
      this.cycleCount = count;
    },

    setStageOccupancy(stages: number[]) {
      this.stageOccupancy = stages;
    },

    setCompileReport(errors: string[], warnings: string[]) {
      this.compileErrors = errors;
      this.compileWarnings = warnings;
    },

    setLoadReport(loadErrors: string[], assemblerDiagnostics: EditorDiagnostic[]) {
      this.loadErrors = loadErrors;
      this.assemblerDiagnostics = assemblerDiagnostics;
    },

    setLoadedPrograms(programs: Record<string, LoadedProgramSnapshot>) {
      this.loadedPrograms = programs;
    },

    setLoadedMemoryPrograms(programs: Record<string, LoadedMemoryProgram>) {
      this.loadedMemoryPrograms = programs;
    },

    setHaltedAtCycle(cycle: number | null) {
      this.haltedAtCycle = cycle;
    },

    setBreakpoints(editorId: string, lines: number[]) {
      this.breakpoints = {
        ...this.breakpoints,
        [editorId]: [...lines].sort((a, b) => a - b),
      };
    },
  },
});

