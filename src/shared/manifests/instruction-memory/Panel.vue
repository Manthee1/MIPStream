<script setup lang="ts">
/** @format */

import { computed, ref, watch } from "vue";
import { NButton, NIcon } from "naive-ui";
import { IconArrowsDown } from "@tabler/icons-vue";
import InstructionMemoryTable from "../../components/InstructionMemoryTable.vue";
import PanelHeader from "../../components/PanelHeader.vue";
import type { ModulePanelProps } from "../../types/manifest";
import type { InstructionMemoryConfig } from "./index";
import type { WordMemoryState } from "../word-memory";
import { ensureStageHighlightStyles, stageByInstruction } from "@/shared/utils/stage-highlight";
import { useProjectStore } from "@/stores/projectStore";
import { useSimulationStore } from "@/stores/simulationStore";
import { getProgramCounter } from "@/composables/useSimulation";

/**
 * Instruction memory panel: a read-only Address / Hex / Code table. The Code
 * column is the load-time source line sanitized through
 * `normalizeInstructionText` (comments stripped, whitespace collapsed),
 * prefixed with its line number (`#line: code`), attributed per designator
 * from `simulationStore.loadedMemoryPrograms`. Rows of the fetch stream's
 * memory highlight the instruction each pipeline stage currently holds, in
 * that stage's deterministic color. While following, the table auto-scrolls
 * to keep the fetched instruction in view. Instruction values are
 * display-only: the ROM is written by program loads, never mid-run.
 */
const props = defineProps<ModulePanelProps<InstructionMemoryConfig, WordMemoryState>>();

const projectStore = useProjectStore();
const simulationStore = useSimulationStore();

/** This memory's loaded program (sanitized code lines + fetch-stream flag). */
const program = computed(() =>
  props.designator === undefined ? undefined : simulationStore.loadedMemoryPrograms[props.designator]);

const pipeline = computed(() =>
  projectStore.currentProject?.architecture?.configuration?.pipeline);

const stageCount = computed(() =>
  pipeline.value?.enabled === true ? pipeline.value.stages.length : 0);

/** First stage with instruction identity (the start-boundary convention). */
const startStage = computed(() => {
  const boundary = pipeline.value?.startStageBoundary;
  if (boundary === undefined) return 0;
  const found = pipeline.value?.stages.findIndex((stage) => stage.id === boundary) ?? -1;
  return found >= 0 ? found : 0;
});

// The stage color classes are generated CSS — one rule set per stage count.
watch(stageCount, (count) => ensureStageHighlightStyles(count), { immediate: true });

const stageNames = computed(() => pipeline.value?.stages.map((stage) => stage.name) ?? []);

/** Stage shorthand (id) per stage index — the row-end pill's label. */
const stageLabels = computed(() => pipeline.value?.stages.map((stage) => stage.id) ?? []);

/** Stage holding each instruction index — the fetch stream's memory only. */
const stageByIndex = computed<Map<number, number> | null>(() => {
  void props.revision;
  if (program.value?.primary !== true) return null;
  const status = simulationStore.status;
  if (status !== "running" && status !== "paused" && status !== "finished") return null;
  const stages = stageByInstruction(simulationStore.stageOccupancy, startStage.value);
  for (const [index, stage] of stages) {
    if (stage >= stageCount.value) stages.delete(index); // stale architecture shape
  }
  return stages;
});

/** Fetch instruction index (PC >>> 2) — the auto-scroll target. */
const fetchIndex = computed<number | null>(() => {
  void props.revision;
  if (program.value?.primary !== true) return null;
  const pc = getProgramCounter();
  return pc === null ? null : (pc >>> 2);
});

/** Follow the fetched instruction; a manual wheel scroll disables it. */
const follow = ref(true);
</script>

<template>
  <div class="h-full bg-surface flex flex-col">
    <PanelHeader title="Instruction Memory">
      <n-button
        quaternary
        circle
        size="tiny"
        :type="follow ? 'primary' : 'default'"
        title="Follow the fetched instruction"
        @click="follow = !follow"
      >
        <template #icon>
          <n-icon><IconArrowsDown /></n-icon>
        </template>
      </n-button>
    </PanelHeader>
    <div class="flex-1 min-h-0" @wheel="follow = false">
      <InstructionMemoryTable
        :words="state.words"
        :bit-width="config.bitWidth"
        :code="program?.code ?? []"
        :line-numbers="program?.lineNumbers ?? []"
        :stage-by-index="stageByIndex"
        :stage-labels="stageLabels"
        :stage-names="stageNames"
        :revision="revision"
        :fetch-index="fetchIndex"
        :follow="follow"
      />
    </div>
  </div>
</template>

