<script setup lang="ts">
/** @format */

import { computed } from "vue";
import { toSigned } from "../utils/number";
import { advanceRegisterNames } from "../utils/registers";
import EditableCell from "./EditableCell.vue";

interface RegisterCell {
  index: number;
  name: string;
  value: number;
  locked: boolean;
}

const props = defineProps<{
  values: Uint32Array;
  registerCount: number;
  bitWidth: number;
  revision?: number;
}>();

const emit = defineEmits<{ (e: "update"): void }>();

/**
 * Compact headerless register grid: registers flow into two columns so the
 * common 32-register file fits without scrolling. The `$name` label is the
 * context; the value is the editable hex word. Falls back to vertical scroll
 * when the panel is too short.
 */
const cells = computed<RegisterCell[]>(() => {
  void props.revision;
  const out: RegisterCell[] = [];
  for (let i = 0; i < props.registerCount; i++) {
    out.push({
      index: i,
      name: "$" + (advanceRegisterNames[i] ?? "r" + i),
      value: i < props.values.length ? props.values[i] : 0,
      locked: i === 0,
    });
  }
  return out;
});

function commit(index: number, value: number): void {
  if (index === 0 || index >= props.values.length) return; // $zero hardwired
  if (props.values[index] !== value) {
    props.values[index] = value;
    emit("update");
  }
}

function title(cell: RegisterCell): string {
  return `${cell.name} · dec ${cell.value >>> 0} · signed ${toSigned(cell.value, props.bitWidth)}`;
}
</script>

<template>
  <div class="h-full overflow-y-auto grid grid-cols-2 gap-x-6 gap-y-0.5 content-start p-1">
    <div
      v-for="cell in cells"
      :key="cell.index"
      class="flex items-center justify-between gap-2 px-1 py-0.5 hover:bg-element"
    >
      <span class="text-[10px] font-mono text-secondary select-none">{{ cell.name }}</span>
      <EditableCell
        :value="cell.value"
        :bit-width="bitWidth"
        format="hex"
        :disabled="cell.locked"
        align="right"
        :title="title(cell)"
        @commit="commit(cell.index, $event)"
      />
    </div>
  </div>
</template>
