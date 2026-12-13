/** @format */

import { watch } from "vue";
import { SimulationEngine } from "@/core/engine/engine";
import type { ArchitectureDocument } from "@/core/engine/compile/compiler";
import { buildLoadPlan, scanSimulationTargets, type BuiltPlan } from "@/core/simulation/program-loader";
import { SimulationSession } from "@/core/simulation/simulation-session";
import { requestArchitectureSnapshot } from "@/editor/core/designer-bridge";
import { documentRevision } from "@/editor/core/selection-bridge";
import { useProjectStore } from "@/stores/projectStore";
import { useSimulationStore, type LoadedMemoryProgram, type LoadedProgramSnapshot } from "@/stores/simulationStore";
import { normalizeInstructionText } from "@/shared/utils/instruction-text";

/**
 * Single owner of the simulation session lifecycle (STYLE_GUIDE §4) — the
 * thin Vue adapter over the framework-free control state machine
 * (`src/core/simulation/simulation-session.ts`):
 *
 * - The `SimulationSession` (and its engine) lives at module scope — never
 *   inside Vue reactivity or Pinia state, so the `Uint32Array` hot path
 *   stays raw.
 * - `runFrame` drives cycles through `requestAnimationFrame` toward the
 *   store's target frequency via `session.advance()`; the UI samples the
 *   buffer on its own display-rate loop.
 * - The compiled engine is invalidated whenever the schematic document
 *   changes (revision bump) and is rebuilt lazily on the next control call;
 *   a loaded program is dropped with it (status → `unloaded`).
 */

let session: SimulationSession | null = null;
let compiledRevision = -1;
let frameRequestId: number | null = null;
let lastFrameTime = 0;
let cycleDebt = 0;
/** Resolved breakpoint instruction indices (fetch stream), null when none. */
let breakpointIndices: Set<number> | null = null;
/** One-shot run-to-cursor target instruction index, null when inactive. */
let runToIndex: number | null = null;

/** Compile source: the live designer document when a canvas is mounted, the
 *  stored architecture otherwise. */
function currentDocument(): ArchitectureDocument {
  const snapshot = requestArchitectureSnapshot();
  if (snapshot) return snapshot;

  const architecture = useProjectStore().currentProject?.architecture;
  return { modules: architecture?.modules ?? [], nets: architecture?.nets ?? [] };
}

/** Mirrors the session (or its absence) into the store. */
function mirrorSession(): void {
  const store = useSimulationStore();
  store.setStatus(session?.status ?? "unloaded");
  store.setCycleCount(session?.cycleCount ?? 0);
  // Defensive copy — the session mutates its occupancy slots in place.
  store.setStageOccupancy(session ? [...session.stageOccupancy] : []);
}

/**
 * (Re)compiles the engine when missing or stale. True when runnable; false
 * when compile errors block execution (reported through the store). A
 * recompile discards any loaded program — the session starts fresh.
 */
export function ensureCompiled(): boolean {
  const store = useSimulationStore();

  if (session && compiledRevision === documentRevision.value) {
    return !session.engine.hasErrors;
  }

  const engine = new SimulationEngine(currentDocument());
  compiledRevision = documentRevision.value;
  store.setCompileReport(
    engine.errors.map((issue) => issue.message),
    engine.warnings.map((issue) => issue.message)
  );

  if (engine.hasErrors) {
    // A broken netlist cannot run; fall back to a halted session.
    stopLoop();
    session = null;
    store.setStatus("stopped");
    store.setCycleCount(0);
    store.setStageOccupancy([]);
    return false;
  }

  session = new SimulationSession(engine, scanSimulationTargets(currentDocument()), pipelineStageCount());
  mirrorSession();
  return true;
}

/** Stage count the session should track instruction occupancy for (0 = none). */
function pipelineStageCount(): number {
  const pipeline = useProjectStore().currentProject?.architecture?.configuration?.pipeline;
  return pipeline?.enabled === true ? pipeline.stages.length : 0;
}

/** Assembles the mapped editors into a load plan for the current session. */
function buildCurrentPlan(): BuiltPlan | null {
  const project = useProjectStore().currentProject;
  if (!project || !session) return null;
  return buildLoadPlan({
    configuration: project.architecture.configuration,
    editors: project.software.editors,
    targets: session.simulationTargets,
  });
}

/** True when any editor's source changed since the program was loaded. */
function sourcesChanged(): boolean {
  if (!session) return false;
  const editors = useProjectStore().currentProject?.software.editors ?? [];
  const loaded = session.loadedSources;
  if (editors.length !== loaded.size) return true;
  return editors.some((entry) => loaded.get(entry.id) !== entry.sourceCode);
}

/**
 * True when any mapped editor's source changed since the program was
 * loaded — the paused/running program is stale (F5 re-assembles before
 * running; the editor shows a "modified" chip). False when nothing is
 * loaded. Read-side export of the restart check.
 */
export function programIsStale(): boolean {
    return sourcesChanged();
}

// Any committed architecture edit invalidates the compiled engine and the
// loaded program — the next control call recompiles fresh. The load-time
// pcLineMaps and memory attributions go stale with the program.
watch(documentRevision, () => {
  stopLoop();
  session = null;
  compiledRevision = -1;
  const store = useSimulationStore();
  store.setLoadedPrograms({});
  store.setLoadedMemoryPrograms({});
  mirrorSession();
});

function startLoop(): void {
  if (frameRequestId !== null) return;
  lastFrameTime = performance.now();
  frameRequestId = requestAnimationFrame(runFrame);
}

function stopLoop(): void {
  if (frameRequestId !== null) {
    cancelAnimationFrame(frameRequestId);
    frameRequestId = null;
  }
  cycleDebt = 0;
}

/** Instruction index at the fetch position, or null when no program/PC. */
function fetchInstructionIndex(): number | null {
  const pc = getProgramCounter();
  return pc === null ? null : (pc >>> 2);
}

/** One animation frame of continuous execution: N engine steps, never Vue-driven. */
function runFrame(now: number): void {
  frameRequestId = null;
  const store = useSimulationStore();
  const activeSession = session;
  if (!activeSession || store.status !== "running") return;

  const elapsedSeconds = Math.max(0, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  // Accrue fractional cycles so slow speeds still advance evenly.
  cycleDebt += elapsedSeconds * store.speed;
  let cycles = Math.floor(cycleDebt);
  // Cap the frame budget at one second of cycles so a long background stall
  // never freezes the tab catching up.
  const frameBudget = Math.max(1, store.speed);
  if (cycles > frameBudget) cycles = frameBudget;
  cycleDebt -= cycles;

  if ((breakpointIndices !== null || runToIndex !== null) && cycles > 0) {
    // Breakpoints armed: step cycle-by-cycle so a break can't be skipped at
    // speed. The fetch index is sampled before each tick — a breakpoint (or
    // the run-to-cursor target) pauses before its instruction executes.
    for (let i = 0; i < cycles; i++) {
      const index = fetchInstructionIndex();
      if (index !== null && (breakpointIndices?.has(index) === true || runToIndex === index)) {
        runToIndex = null;
        pauseProgram();
        break;
      }
      activeSession.advance(1);
      if (activeSession.status !== "running") break;
    }
  } else {
    activeSession.advance(cycles);
  }
  store.setCycleCount(activeSession.cycleCount);
  store.setStageOccupancy([...activeSession.stageOccupancy]);

  // The program halted (finished) or a breakpoint paused it — don't
  // reschedule a frame.
  if (activeSession.status !== "running") {
    if (activeSession.status === "finished") {
      store.setHaltedAtCycle(activeSession.cycleCount);
    }
    return;
  }

  frameRequestId = requestAnimationFrame(runFrame);
}

// --------------------------------------------------------------- control API

/** Stores a built plan's load report; true when the load succeeded. */
function reportLoad(built: BuiltPlan, ok: boolean, loadErrors: string[]): boolean {
  const store = useSimulationStore();
  store.setLoadReport([...built.loadErrors, ...loadErrors], built.plan.assemblerDiagnostics);
  store.setHaltedAtCycle(null);
  // Load-time program snapshots exist only for a successful load — they drive
  // the current-instruction highlight, the stage instruction visualizer and
  // the instruction memory panel.
  const programs: Record<string, LoadedProgramSnapshot> = {};
  const memoryPrograms: Record<string, LoadedMemoryProgram> = {};
  if (ok) {
    built.plan.entries.forEach((entry, entryIndex) => {
      const sourceLines = entry.source.replace(/\r\n?/g, "\n").split("\n");
      programs[entry.editorId] = {
        pcLineMap: entry.pcLineMap,
        sourceLines,
      };
      // Instruction-memory attribution (task -3120): the sanitized code line
      // per instruction word, plus the fetch-stream flag. Later entries
      // overwrite earlier ones — the loader writes images in the same order —
      // and the first entry's targets are the fetch stream's memories (the
      // halt-detection convention).
      const code = entry.pcLineMap.map((line) => normalizeInstructionText(sourceLines[line - 1] ?? ""));
      for (const designator of entry.imemImages.keys()) {
        memoryPrograms[designator] = {
          code,
          lineNumbers: entry.pcLineMap,
          primary: memoryPrograms[designator]?.primary ?? entryIndex === 0,
        };
      }
    });
  }
  store.setLoadedPrograms(programs);
  store.setLoadedMemoryPrograms(memoryPrograms);
  resolveBreakpoints();
  mirrorSession();
  return ok;
}

/**
 * Resolves the store's per-editor breakpoints into instruction indices on
 * the fetch stream (the first loaded program — the halt-detection
 * convention's primary program). Re-computed on every successful load so
 * line → index stays fresh.
 */
function resolveBreakpoints(): void {
  const store = useSimulationStore();
  const programs = store.loadedPrograms;
  const primaryEditorId = Object.keys(programs)[0];
  const map = primaryEditorId === undefined ? undefined : programs[primaryEditorId]?.pcLineMap;
  const lines = primaryEditorId === undefined ? undefined : store.breakpoints[primaryEditorId];

  breakpointIndices = null;
  if (map === undefined || lines === undefined || lines.length === 0) return;
  const lineSet = new Set(lines);
  const indices = new Set<number>();
  map.forEach((line, index) => {
    if (lineSet.has(line)) indices.add(index);
  });
  breakpointIndices = indices.size > 0 ? indices : null;
}

/**
 * Load Program: assemble every mapped editor, write the images into the
 * engine's memories, and pause at instruction 0. True when a program is
 * loaded; failures surface through `simulationStore.loadErrors` and
 * `simulationStore.assemblerDiagnostics`.
 */
export function loadProgram(): boolean {
  if (!ensureCompiled()) return false;
  const built = buildCurrentPlan();
  if (!built || !session) return false;

  stopLoop();
  runToIndex = null;
  const report = session.load(built.plan);
  return reportLoad(built, report.ok, report.loadErrors);
}

/**
 * Start Program: resume a paused session whose source is unchanged;
 * otherwise assemble, load and run the current source (spec:
 * "assembles/loads code and immediately begins"). A paused program whose
 * source drifted since the load re-assembles first — F5 never runs stale
 * code (the same reload contract as Restart).
 */
export function startProgram(): boolean {
  if (!ensureCompiled() || !session) return false;

  if (session.status !== "running" && (session.status !== "paused" || sourcesChanged())) {
    const built = buildCurrentPlan();
    if (!built) return false;
    const report = session.load(built.plan);
    if (!reportLoad(built, report.ok, report.loadErrors)) return false;
  }

  if (!session.start()) return false;
  const store = useSimulationStore();
  store.setHaltedAtCycle(null);
  store.setStatus("running");
  startLoop();
  return true;
}

/** Pause Program: halts continuous execution at the current cycle. */
export function pauseProgram(): boolean {
  if (!session?.pause()) return false;
  stopLoop();
  mirrorSession();
  return true;
}

/**
 * Stop Program: terminates the session. State (registers, memory, cycle
 * count) is preserved for inspection; only Load/Start/Restart rebuild it.
 */
export function stopProgram(): boolean {
  if (!session?.stop()) return false;
  stopLoop();
  runToIndex = null;
  mirrorSession();
  return true;
}

/**
 * Next Step: executes one clock cycle and re-pauses. Auto-loads first when
 * no program is loaded yet (equivalent to Load + Step — this is also what
 * keeps mapping-less netlists steppable); rejected while running/finished.
 */
export function stepProgram(): boolean {
  if (!ensureCompiled() || !session) return false;

  if (session.status === "unloaded" || session.status === "stopped") {
    const built = buildCurrentPlan();
    if (!built) return false;
    const report = session.load(built.plan);
    if (!reportLoad(built, report.ok, report.loadErrors)) return false;
  }

  const result = session.step();
  if (result === null) return false;
  const store = useSimulationStore();
  if (result === "finished") store.setHaltedAtCycle(session.cycleCount);
  store.setStatus(result);
  store.setCycleCount(session.cycleCount);
  store.setStageOccupancy([...session.stageOccupancy]);
  return true;
}

/**
 * Restart Program: rewind to the loaded state (fresh registers/memory,
 * images re-applied, paused at instruction 0). Re-assembles only when the
 * source changed since the last load.
 */
export function restartProgram(): boolean {
  if (!ensureCompiled() || !session) return false;
  if (!session.hasProgram || session.status === "stopped" || session.status === "unloaded") {
    return false;
  }

  stopLoop();
  if (sourcesChanged()) {
    const built = buildCurrentPlan();
    if (!built) return false;
    const report = session.load(built.plan);
    return reportLoad(built, report.ok, report.loadErrors);
  }
  if (!session.restart()) return false;
  const store = useSimulationStore();
  store.setHaltedAtCycle(null);
  mirrorSession();
  return true;
}

/** Live engine for read-only sampling (null before the first compile). */
export function getEngine(): SimulationEngine | null {
  return session?.engine ?? null;
}

/**
 * Tracked pipeline occupancy of the loaded session — the instruction index
 * sitting in each stage (advanced once per executed clock cycle by the
 * session; `-1` = empty/squashed slot), or empty when untracked. Pure
 * read-only sampling for the stage instruction visualizer.
 */
export function getStageOccupancy(): readonly number[] {
  return session?.stageOccupancy ?? [];
}

/**
 * Live program counter of the loaded session (byte address, the `std.pc` q
 * port), or null when nothing is loaded / no PC exists. The instruction
 * index is `pc >>> 2` — the same contract halt detection uses.
 */
export function getProgramCounter(): number | null {
  if (!session?.hasProgram) return null;
  const designator = session.simulationTargets.pcDesignator;
  if (designator === null) return null;
  return session.engine.getPortValue(designator, "q");
}

/**
 * Run to Cursor: one-shot breakpoint on a source line, then start. Resolves
 * the line against the fetch stream's `pcLineMap` and clears itself when
 * hit. False when the line has no instruction.
 */
export function runToLine(line: number): boolean {
  const store = useSimulationStore();
  const programs = store.loadedPrograms;
  const primaryEditorId = Object.keys(programs)[0];
  const map = primaryEditorId === undefined ? undefined : programs[primaryEditorId]?.pcLineMap;
  if (map === undefined) return false;
  const index = map.indexOf(line);
  if (index < 0) return false;
  runToIndex = index;
  const ok = startProgram();
  if (!ok) runToIndex = null;
  return ok;
}

/**
 * Component-facing simulation API. All engine mutation funnels through the
 * module-scope functions above; the store mirrors status for the UI.
 */
export function useSimulation() {
  return {
    loadProgram,
    startProgram,
    pauseProgram,
    stopProgram,
    stepProgram,
    restartProgram,
    programIsStale,
    runToLine,
    ensureCompiled,
    getEngine,
  };
}

