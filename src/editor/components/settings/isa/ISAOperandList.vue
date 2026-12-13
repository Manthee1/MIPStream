<script setup lang="ts">
/** @format */

import { NButton, NIcon, NSelect, NText } from 'naive-ui';
import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-vue';
import type { InstructionOperandConfig, field_types } from '@/shared/types/isa';

/**
 * Ordered operand editor shared by the ISA instruction and instruction-type
 * editors (task -3709): one row per operand — position, field, interpretation
 * kind, the memory_address base register, reorder and remove. Rows wrap
 * within their (width-capped) column; the selects are deliberately narrow
 * (`consistent-menu-width` off keeps the dropdown menus fully readable while
 * the triggers ellipsize). `operands` are draft objects mutated in place,
 * like every settings page.
 */

const FIELD_KIND_OPTIONS: { label: string; value: field_types }[] = [
  { label: 'Register', value: 'register' },
  { label: 'Raw value', value: 'raw_value' },
  { label: 'Label absolute', value: 'label_absolute' },
  { label: 'Label relative', value: 'label_relative' },
  { label: 'Memory address', value: 'memory_address' },
];

const props = defineProps<{
  operands: InstructionOperandConfig[];
  /** Select options for the operand field (and the memory base register). */
  fieldOptions: { label: string; value: string }[];
}>();

function setField(index: number, field: string): void {
  props.operands[index][0] = field;
}

function setKind(index: number, kind: field_types): void {
  props.operands[index][1] = kind;
}

function setBase(index: number, base: string | null): void {
  props.operands[index][2] = base ?? undefined;
}

function move(index: number, delta: number): void {
  const target = index + delta;
  if (target < 0 || target >= props.operands.length) return;
  const [entry] = props.operands.splice(index, 1);
  if (entry) props.operands.splice(target, 0, entry);
}

function remove(index: number): void {
  props.operands.splice(index, 1);
}

/** Adds an operand on the first field not bound to one yet. */
function add(): void {
  const used = new Set(props.operands.map((operand) => operand[0]));
  const field = props.fieldOptions.find((option) => !used.has(option.value))?.value;
  if (field === undefined) return;
  props.operands.push([field, 'raw_value']);
}
</script>

<template>
  <div class="flex flex-col gap-1">
    <div v-for="(operand, index) in operands" :key="index" class="flex flex-wrap items-center gap-1">
      <n-text depth="3" class="w-4 shrink-0 text-right text-[10px] tabular-nums">
        #{{ index + 1 }}
      </n-text>
      <n-select
        size="small"
        class="w-20 shrink-0"
        :consistent-menu-width="false"
        :value="operand[0]"
        :options="fieldOptions"
        @update:value="(value: string | number | null) => value !== null && setField(index, String(value))"
      />
      <n-select
        size="small"
        class="w-[6.5rem] shrink-0"
        :consistent-menu-width="false"
        :value="operand[1] ?? 'raw_value'"
        :options="FIELD_KIND_OPTIONS"
        @update:value="(value: string | number | null) => value !== null && setKind(index, String(value) as field_types)"
      />
      <n-select
        v-if="(operand[1] ?? 'raw_value') === 'memory_address'"
        size="small"
        class="w-20 shrink-0"
        :consistent-menu-width="false"
        placeholder="base reg"
        :value="operand[2] ?? null"
        :options="fieldOptions"
        @update:value="(value: string | number | null) => setBase(index, value === null ? null : String(value))"
      />
      <n-button size="tiny" quaternary :disabled="index === 0" @click="move(index, -1)">
        <n-icon :size="12"><IconArrowUp /></n-icon>
      </n-button>
      <n-button size="tiny" quaternary :disabled="index === operands.length - 1" @click="move(index, 1)">
        <n-icon :size="12"><IconArrowDown /></n-icon>
      </n-button>
      <n-button size="tiny" quaternary type="error" @click="remove(index)">
        <n-icon :size="12"><IconTrash /></n-icon>
      </n-button>
    </div>
    <n-button size="tiny" quaternary :disabled="fieldOptions.length === 0" @click="add">
      <template #icon><n-icon :size="12"><IconPlus /></n-icon></template>
      Add operand
    </n-button>
  </div>
</template>