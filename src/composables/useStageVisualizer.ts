/** @format */

import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { getStageOccupancy } from '@/composables/useSimulation';
import { normalizeInstructionText } from '@/shared/utils/instruction-text';
import { stageColor } from '@/shared/utils/stage-highlight';
import type { LoadedProgramSnapshot } from '@/stores/simulationStore';
import { useProjectStore } from '@/stores/projectStore';
import { useSimulationStore } from '@/stores/simulationStore';

/** One stage's slice of the visualizer bar. */
export interface StageInstructionCell {
  stageId: string;
  stageName: string;
  /** Deterministic stage accent — the shared stage-color legend (task -2975). */
  color: string;
  /** Normalized instruction text at this stage, or null (nothing to show). */
  instruction: string | null;
}

/**
 * Stage instruction visualizer (task -4978, fixed by -2551): maps the
 * session's tracked pipeline occupancy — which instruction index sits in
 * which stage, advanced once per executed clock cycle by
 * `SimulationSession` (the "snake"; see `pipeline-occupancy.ts`) — onto
 * source text at display rate.
 *
 * Occupancy is bookkeeping, never inference: identity is assigned at fetch
 * (the PC through the load-time `pcLineMap`) and moves one stage per cycle,
 * so an instruction the netlist never fetched can never appear, duplicate
 * instructions are exact, and flushed slots show empty. Stages before
 * `startStageBoundary` perform pre-fetch work — no identity.
 *
 * Instruction text comes from the primary loaded program (mapping order —
 * the halt-detection convention's first entry), rendered as written in the
 * editor with light normalization.
 *
 * Pure sampling of the non-reactive session through `getStageOccupancy()`;
 * reactive cells update only when a value actually changed.
 */
export function useStageVisualizer() {
  const projectStore = useProjectStore();
  const simulationStore = useSimulationStore();

  const cells = ref<StageInstructionCell[]>([]);

  const visible = computed(() => {
    const pipeline = projectStore.currentProject?.architecture?.configuration?.pipeline;
    return pipeline?.enabled === true
      && pipeline.showInstructionBar !== false
      && pipeline.stages.length > 0;
  });

  /** Primary loaded program: the first mapping entry (halt-detection order). */
  function primaryProgram(): LoadedProgramSnapshot | null {
    const entries = Object.values(simulationStore.loadedPrograms);
    return entries[0] ?? null;
  }

  /** Source-line text of one instruction index, or null when unmapped. */
  function lineText(program: LoadedProgramSnapshot, index: number): string | null {
    const line = program.pcLineMap[index];
    const sourceLine = program.sourceLines[line - 1];
    return sourceLine === undefined ? null : normalizeInstructionText(sourceLine);
  }

  function sample(): void {
    const pipeline = projectStore.currentProject?.architecture?.configuration?.pipeline;
    if (!pipeline?.enabled || pipeline.showInstructionBar === false || pipeline.stages.length === 0) {
      commit([]);
      return;
    }

    const occupancy = getStageOccupancy();
    const program = primaryProgram();

    // Stages before the start boundary perform pre-fetch work — no identity.
    let startIndex = 0;
    if (pipeline.startStageBoundary) {
      const found = pipeline.stages.findIndex((stage) => stage.id === pipeline.startStageBoundary);
      if (found >= 0) startIndex = found;
    }

    const next: StageInstructionCell[] = pipeline.stages.map((stage, index) => {
      const occupant = program !== null ? occupancy[index] : undefined;
      return {
        stageId: stage.id,
        stageName: stage.name,
        color: stageColor(index, pipeline.stages.length).accent,
        instruction:
          index >= startIndex && occupant !== undefined && occupant >= 0
            ? lineText(program!, occupant)
            : null,
      };
    });

    commit(next);
  }

  /** Dirty-check commit — reactive writes only when something changed. */
  function commit(next: StageInstructionCell[]): void {
    const current = cells.value;
    if (
      current.length === next.length
      && current.every(
        (cell, index) =>
          cell.stageId === next[index].stageId
          && cell.color === next[index].color
          && cell.instruction === next[index].instruction,
      )
    ) {
      return;
    }
    cells.value = next;
  }

  // Display-rate sampling loop (the SchematicViewer pattern) — cheap no-op
  // while hidden, dirty-checked while visible.
  let frameRequestId: number | null = null;

  function loop(): void {
    frameRequestId = null;
    if (visible.value) sample();
    frameRequestId = requestAnimationFrame(loop);
  }

  onMounted(() => {
    frameRequestId = requestAnimationFrame(loop);
  });

  onBeforeUnmount(() => {
    if (frameRequestId !== null) cancelAnimationFrame(frameRequestId);
    frameRequestId = null;
  });

  return { visible, cells };
}

