<script setup lang="ts">
/** @format */

import { ref } from "vue";
import { IconLayoutGrid, IconTable } from "@tabler/icons-vue";
import type { ModulePanelProps } from "../../types/manifest";
import type { RegisterFileConfig } from "./index";
import type { RegisterFileState } from "./logic";
import PanelHeader from "../../components/PanelHeader.vue";
import PanelViewToggle, { type ViewOption } from "../../components/PanelViewToggle.vue";
import RegisterFileTable from "../../components/RegisterFileTable.vue";
import RegisterFileGrid from "../../components/RegisterFileGrid.vue";

/**
 * Register file panel: a classic table and a headerless two-column compact
 * grid, toggled in place. Both views edit through click-to-edit cells and
 * mutate the shared engine buffer directly, emitting `update` afterwards.
 */
defineProps<ModulePanelProps<RegisterFileConfig, RegisterFileState>>();
const emit = defineEmits<{ (e: "update"): void }>();

const view = ref<"table" | "grid">("table");

const viewOptions: ViewOption[] = [
  { value: "table", label: "Table", icon: IconTable },
  { value: "grid", label: "Compact", icon: IconLayoutGrid },
];
</script>

<template>
  <div class="h-full bg-surface flex flex-col">
    <PanelHeader title="Register File">
      <PanelViewToggle v-model="view" :options="viewOptions" />
    </PanelHeader>
    <div class="flex-1 min-h-0">
      <RegisterFileTable
        v-if="view === 'table'"
        :values="state.values"
        :register-count="config.registerCount"
        :bit-width="config.bitWidth"
        :revision="revision"
        @update="emit('update')"
      />
      <RegisterFileGrid
        v-else
        :values="state.values"
        :register-count="config.registerCount"
        :bit-width="config.bitWidth"
        :revision="revision"
        @update="emit('update')"
      />
    </div>
  </div>
</template>
