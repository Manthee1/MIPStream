<script setup lang="ts">
/** @format */

import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { AssemblerFieldConfig } from '@/shared/types/isa';
import { bitsFromRanges, coveredBits } from '@/shared/utils/bit-ranges';

/**
 * Visual bit map for the ISA field editor (task -3709): one row per field,
 * one toggleable cell per bit of the word, MSB on the left. A click toggles
 * a cell; dragging paints cells to the inverse of the first cell's state;
 * the row label selects the field for its numeric segment editor. The grid
 * only emits intents — the owning editor normalizes ranges and derives
 * widths through the pure bit-range algebra.
 */

const props = defineProps<{
  /** Column count (word width). */
  totalBits: number;
  /** Field rows in draw order. */
  fields: AssemblerFieldConfig[];
  /** Selected field name (its row label highlights). */
  selected?: string | null;
}>();

const emit = defineEmits<{
  (e: 'toggle', field: string, bit: number): void;
  (e: 'paint', field: string, bit: number, on: boolean): void;
  (e: 'select', field: string | null): void;
}>();

/** Bit columns, MSB left. */
const bitColumns = computed(() => {
  const columns: number[] = [];
  for (let bit = props.totalBits - 1; bit >= 0; bit--) columns.push(bit);
  return columns;
});

/** Coverage per field name. */
const coverage = computed(() => {
  const map = new Map<string, Set<number>>();
  for (const field of props.fields) map.set(field.field, bitsFromRanges(field.ranges));
  return map;
});

function isCovered(field: string, bit: number): boolean {
  return coverage.value.get(field)?.has(bit) ?? false;
}

// ------------------------------------------------------------ drag painting

/** Active paint: cells entered while set paint to `on`. */
const paint = ref<{ field: string; on: boolean } | null>(null);

function startPaint(field: string, bit: number): void {
  const on = !isCovered(field, bit);
  paint.value = { field, on };
  emit('paint', field, bit, on);
}

function continuePaint(field: string, bit: number): void {
  if (!paint.value || paint.value.field !== field) return;
  emit('paint', field, bit, paint.value.on);
}

function stopPaint(): void {
  paint.value = null;
}

function onWindowPointerUp(): void {
  stopPaint();
}

onMounted(() => window.addEventListener('pointerup', onWindowPointerUp));
onBeforeUnmount(() => window.removeEventListener('pointerup', onWindowPointerUp));
</script>

<template>
  <div class="overflow-x-auto pb-1">
    <!-- One flat CSS grid: label column + one column per bit, so the ruler
         and every field row share identical column tracks. -->
    <div
      class="inline-grid gap-0.5 select-none"
      :style="{ gridTemplateColumns: `10rem repeat(${totalBits}, 1rem)` }"
      @pointerleave="stopPaint"
    >
      <!-- Ruler: bit indices, MSB left. -->
      <div class="h-4 flex items-center">
        <span class="text-[9px] uppercase tracking-widest text-secondary">bit</span>
      </div>
      <div v-for="bit in bitColumns" :key="bit" class="h-4 flex items-center justify-center">
        <span class="text-[9px] tabular-nums text-secondary">{{ bit }}</span>
      </div>

      <!-- One row per field: label + toggleable bit cells. -->
      <template v-for="field in fields" :key="field.field">
        <button
          type="button"
          class="h-[18px] text-left pr-1 truncate text-xs"
          :class="selected === field.field ? 'text-primary font-bold' : 'text-secondary'"
          :title="`${field.label} · ${coveredBits(field.ranges)} bits`"
          @click="emit('select', selected === field.field ? null : field.field)"
        >
          <span class="font-mono">{{ field.field }}</span>
          <span class="ml-1 tabular-nums opacity-60">{{ coveredBits(field.ranges) }}b</span>
        </button>
        <button
          v-for="bit in bitColumns"
          :key="bit"
          type="button"
          role="checkbox"
          :aria-checked="isCovered(field.field, bit)"
          :aria-label="`${field.field} bit ${bit}`"
          :title="`${field.field} · bit ${bit}`"
          class="h-[18px] justify-self-stretch"
          :class="isCovered(field.field, bit) ? 'bg-primary' : 'bg-element hover:bg-primary/20'"
          @pointerdown.prevent="startPaint(field.field, bit)"
          @pointerenter="continuePaint(field.field, bit)"
          @keyup.enter.prevent="emit('toggle', field.field, bit)"
          @keyup.space.prevent="emit('toggle', field.field, bit)"
        />
      </template>
    </div>
  </div>
</template>