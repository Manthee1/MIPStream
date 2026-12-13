<script setup lang="ts">
/** @format */

import { computed, ref } from 'vue';
import { NButton, NIcon, NInput, NInputNumber, NPopconfirm, NText } from 'naive-ui';
import { IconPlus, IconTrash } from '@tabler/icons-vue';
import type { AssemblerConfig, AssemblerFieldConfig } from '@/shared/types/isa';
import { effectiveTotalBits } from '@/shared/types/isa';
import {
  coveredBits,
  normalizeFieldRanges,
  setRangeBit,
  toggleRangeBit,
  type BitRange,
} from '@/shared/utils/bit-ranges';
import BitFieldGrid from './BitFieldGrid.vue';

/**
 * ISA "Fields" section (task -3709): a visual field × bit map (see
 * BitFieldGrid) plus the numeric segment editor for the selected field. Both
 * views edit the same ranges; every write goes through the pure bit-range
 * algebra, so segments stay normalized and `bits` is always the covered
 * width. Renames and deletes cascade into every field-name reference.
 */

const props = defineProps<{ isa: AssemblerConfig }>();

/** Selected field row — expands the numeric segment editor below the map. */
const selected = ref<string | null>(null);

const selectedField = computed(
  () => props.isa.fields.find((field) => field.field === selected.value) ?? null,
);

/**
 * Column count for the bit map: the effective word width, but never narrower
 * than a stale field's widest range (out-of-word bits stay visible and
 * editable; validation flags them).
 */
const wordBits = computed(() => {
  const effective = effectiveTotalBits(props.isa);
  const widest = props.isa.fields.reduce(
    (max, field) => Math.max(max, ...field.ranges.map(([, end]) => end + 1)),
    0,
  );
  return Math.max(effective, widest);
});

/** Writes normalized ranges back and derives `bits` from the coverage. */
function applyRanges(field: AssemblerFieldConfig, ranges: BitRange[]): void {
  field.ranges = normalizeFieldRanges(ranges);
  field.bits = coveredBits(field.ranges);
}

function onToggleBit(fieldName: string, bit: number): void {
  const field = props.isa.fields.find((candidate) => candidate.field === fieldName);
  if (field) applyRanges(field, toggleRangeBit(field.ranges, bit));
}

function onPaintBit(fieldName: string, bit: number, on: boolean): void {
  const field = props.isa.fields.find((candidate) => candidate.field === fieldName);
  if (field) applyRanges(field, setRangeBit(field.ranges, bit, on));
}

// ----------------------------------------------------------------- field rows

function addField(): void {
  let n = props.isa.fields.length + 1;
  let name = `field${n}`;
  while (props.isa.fields.some((field) => field.field === name)) name = `field${++n}`;
  const previous = props.isa.fields[props.isa.fields.length - 1];
  const lastEnd = previous?.ranges[previous.ranges.length - 1]?.[1] ?? -1;
  const start = Math.max(0, lastEnd + 1);
  props.isa.fields.push({ field: name, label: name, bits: 1, ranges: [[start, start]] });
  selected.value = name;
}

/** Renames the selected field, cascading the new name into every reference. */
function renameField(next: string): void {
  const field = selectedField.value;
  if (!field) return;
  const name = next.trim();
  if (!name || name === field.field) return;
  if (props.isa.fields.some((candidate) => candidate.field === name && candidate !== field)) return;

  const previous = field.field;
  field.field = name;
  selected.value = name;
  renameReferences(previous, name);
}

function renameReferences(previous: string, name: string): void {
  for (const type of props.isa.instruction_types) {
    type.fields = type.fields.map((fieldName) => (fieldName === previous ? name : fieldName));
    if (type.default_field_values && previous in type.default_field_values) {
      type.default_field_values[name] = type.default_field_values[previous];
      delete type.default_field_values[previous];
    }
    for (const operand of type.default_operands ?? []) {
      if (operand[0] === previous) operand[0] = name;
      if (operand[2] === previous) operand[2] = name;
    }
  }
  for (const instruction of props.isa.instruction_set_config) {
    if (instruction.field_values && previous in instruction.field_values) {
      instruction.field_values[name] = instruction.field_values[previous];
      delete instruction.field_values[previous];
    }
    for (const operand of instruction.operands) {
      if (operand[0] === previous) operand[0] = name;
      if (operand[2] === previous) operand[2] = name;
    }
  }
}

function removeField(name: string): void {
  const index = props.isa.fields.findIndex((field) => field.field === name);
  if (index === -1) return;
  props.isa.fields.splice(index, 1);
  if (selected.value === name) selected.value = null;
  stripReferences(name);
}

function stripReferences(name: string): void {
  for (const type of props.isa.instruction_types) {
    type.fields = type.fields.filter((fieldName) => fieldName !== name);
    delete type.default_field_values?.[name];
    if (type.default_operands) {
      type.default_operands = type.default_operands.filter(
        (operand) => operand[0] !== name && operand[2] !== name,
      );
    }
  }
  for (const instruction of props.isa.instruction_set_config) {
    delete instruction.field_values?.[name];
    instruction.operands = instruction.operands.filter(
      (operand) => operand[0] !== name && operand[2] !== name,
    );
  }
}

function setLabel(value: string): void {
  if (selectedField.value) selectedField.value.label = value;
}

// ------------------------------------------------------------------ segments

function setSegmentStart(rangeIndex: number, value: number | null): void {
  const field = selectedField.value;
  if (!field || value === null) return;
  const ranges = field.ranges.map((range) => [...range] as BitRange);
  const range = ranges[rangeIndex];
  if (!range) return;
  range[0] = Math.max(0, value);
  if (range[1] < range[0]) range[1] = range[0];
  applyRanges(field, ranges);
}

function setSegmentEnd(rangeIndex: number, value: number | null): void {
  const field = selectedField.value;
  if (!field || value === null) return;
  const ranges = field.ranges.map((range) => [...range] as BitRange);
  const range = ranges[rangeIndex];
  if (!range) return;
  range[1] = Math.max(range[0], value);
  applyRanges(field, ranges);
}

function removeSegment(rangeIndex: number): void {
  const field = selectedField.value;
  if (!field) return;
  applyRanges(field, field.ranges.filter((_, index) => index !== rangeIndex));
}

function addSegment(): void {
  const field = selectedField.value;
  if (!field) return;
  const lastEnd = field.ranges[field.ranges.length - 1]?.[1] ?? -1;
  const start = Math.max(0, lastEnd + 1);
  applyRanges(field, [...field.ranges, [start, start]]);
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex items-center justify-between gap-3">
      <div>
        <n-text strong class="text-sm">Instruction fields</n-text>
        <n-text depth="3" class="block text-xs">
          Click or drag the bit cells to shape each field's segments — adjacent cells merge
          automatically. Overlap across fields is legal (R/I/J formats share the word).
        </n-text>
      </div>
      <n-button size="tiny" dashed @click="addField">
        <template #icon><n-icon :size="14"><IconPlus /></n-icon></template>
        Add field
      </n-button>
    </div>

    <n-text v-if="isa.fields.length === 0" depth="3" class="text-xs">No fields yet.</n-text>

    <template v-else>
      <BitFieldGrid
        :total-bits="wordBits"
        :fields="isa.fields"
        :selected="selected"
        @toggle="onToggleBit"
        @paint="onPaintBit"
        @select="(field: string | null) => (selected = field)"
      />

      <!-- Numeric companion to the visual map for the selected field. -->
      <div v-if="selectedField" class="border border-border-color bg-surface p-3 flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <n-input
            size="small"
            class="w-36 font-mono"
            :value="selectedField.field"
            @update:value="renameField"
          />
          <n-input
            size="small"
            class="flex-1"
            placeholder="Label"
            :value="selectedField.label"
            @update:value="setLabel"
          />
          <n-text depth="3" class="text-xs whitespace-nowrap tabular-nums">
            {{ coveredBits(selectedField.ranges) }} bits ·
            {{ selectedField.ranges.length }} segment{{ selectedField.ranges.length === 1 ? '' : 's' }}
          </n-text>
          <n-popconfirm @positive-click="removeField(selectedField.field)">
            <template #trigger>
              <n-button size="tiny" quaternary type="error">
                <n-icon :size="14"><IconTrash /></n-icon>
              </n-button>
            </template>
            Remove "{{ selectedField.field }}" and every reference to it (type fields, defaults,
            instruction values and operands)?
          </n-popconfirm>
        </div>

        <div class="flex flex-col gap-1">
          <n-text depth="3" class="text-[10px] uppercase tracking-widest">
            Segments (inclusive, LSB-indexed)
          </n-text>
          <div class="flex flex-wrap items-center gap-2">
            <div
              v-for="(range, rangeIndex) in selectedField.ranges"
              :key="rangeIndex"
              class="flex items-center gap-1"
            >
              <n-input-number
                size="small"
                class="w-16"
                :min="0"
                :show-button="false"
                :value="range[0]"
                @update:value="(value: number | null) => setSegmentStart(rangeIndex, value)"
              />
              <span class="text-[10px] opacity-60">to</span>
              <n-input-number
                size="small"
                class="w-16"
                :min="0"
                :show-button="false"
                :value="range[1]"
                @update:value="(value: number | null) => setSegmentEnd(rangeIndex, value)"
              />
              <n-button
                size="tiny"
                quaternary
                type="error"
                :disabled="selectedField.ranges.length === 1"
                @click="removeSegment(rangeIndex)"
              >
                <n-icon :size="12"><IconTrash /></n-icon>
              </n-button>
            </div>
            <n-button size="tiny" quaternary @click="addSegment">
              <template #icon><n-icon :size="12"><IconPlus /></n-icon></template>
              Add segment
            </n-button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>