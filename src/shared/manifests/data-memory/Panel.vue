<script setup lang="ts">
/** @format */

import { ref } from "vue";
import { IconBinary, IconTable } from "@tabler/icons-vue";
import type { ModulePanelProps } from "../../types/manifest";
import type { DataMemoryConfig } from "./index";
import type { WordMemoryState } from "../word-memory";
import PanelHeader from "../../components/PanelHeader.vue";
import PanelViewToggle, { type ViewOption } from "../../components/PanelViewToggle.vue";
import DataMemoryTable from "../../components/DataMemoryTable.vue";
import DataMemoryHexView from "../../components/DataMemoryHexView.vue";

/**
 * Data memory panel: a classic table and a classic hex-dump view (range
 * selection + multi-format inspector), toggled in place. Both edit through
 * click-to-edit cells against the shared engine buffer.
 */
defineProps<ModulePanelProps<DataMemoryConfig, WordMemoryState>>();
const emit = defineEmits<{ (e: "update"): void }>();

const view = ref<"table" | "hex">("table");

const viewOptions: ViewOption[] = [
  { value: "table", label: "Table", icon: IconTable },
  { value: "hex", label: "Hex", icon: IconBinary },
];
</script>

<template>
  <div class="h-full bg-surface flex flex-col">
    <PanelHeader title="Data Memory">
      <PanelViewToggle v-model="view" :options="viewOptions" />
    </PanelHeader>
    <div class="flex-1 min-h-0">
      <DataMemoryTable
        v-if="view === 'table'"
        :words="state.words"
        :bit-width="config.bitWidth"
        :revision="revision"
        @update="emit('update')"
      />
      <DataMemoryHexView
        v-else
        :words="state.words"
        :bit-width="config.bitWidth"
        :revision="revision"
        @update="emit('update')"
      />
    </div>
  </div>
</template>
