<script setup lang="ts">
/** @format */

import { computed } from 'vue';
import { NButton, NIcon, NInput, NInputNumber, NPopconfirm, NSelect, NText } from 'naive-ui';
import { IconPlus, IconTrash } from '@tabler/icons-vue';
import type {
  AssemblerConfig,
  InstructionOperandConfig,
  InstructionTypeConfig,
} from '@/shared/types/isa';
import SettingsTable from '../SettingsTable.vue';
import ISAOperandList from './ISAOperandList.vue';

/**
 * ISA "Instruction types" section (task -3709): one table row per format
 * family. Default field values render as a mini-grid — one small input per
 * selected field (blank inherits nothing; clearing removes the default) —
 * and default operands go through the shared ordered operand editor. No
 * more add/remove-per-key choreography: every `size="tiny"` control is gone
 * (Naive ships no styles for that size, which is why the old value rows
 * never rendered).
 */

const props = defineProps<{ isa: AssemblerConfig }>();

const fieldOptions = computed(() =>
  props.isa.fields.map((field) => ({ label: field.label || field.field, value: field.field })),
);

/** Legacy types may lack a default_operands array — the list needs one. */
function operandsOf(type: InstructionTypeConfig): InstructionOperandConfig[] {
  type.default_operands ??= [];
  return type.default_operands;
}

function addType(): void {
  props.isa.instruction_types.push({
    type: `T${props.isa.instruction_types.length + 1}`,
    description: '',
    fields: [],
    default_field_values: {},
    default_operands: [],
  });
}

function removeType(index: number): void {
  const [removed] = props.isa.instruction_types.splice(index, 1);
  if (!removed) return;
  // Instructions that referenced the deleted type keep working but lose the link.
  for (const instruction of props.isa.instruction_set_config) {
    if (instruction.type === removed.type) instruction.type = undefined;
  }
}

/** Default value for one field: writing sets, clearing removes. */
function setDefaultValue(type: InstructionTypeConfig, field: string, value: number | null): void {
  type.default_field_values ??= {};
  if (value === null) {
    delete type.default_field_values[field];
    return;
  }
  type.default_field_values[field] = value;
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex items-center justify-between gap-3">
      <div>
        <n-text strong class="text-sm">Instruction types</n-text>
        <n-text depth="3" class="block text-xs">
          Format families (e.g. R/I/J); new instructions prefill from their defaults.
        </n-text>
      </div>
      <n-button size="tiny" dashed @click="addType">
        <template #icon><n-icon :size="14"><IconPlus /></n-icon></template>
        Add type
      </n-button>
    </div>

    <n-text v-if="isa.instruction_types.length === 0" depth="3" class="text-xs">
      No instruction types yet.
    </n-text>

    <SettingsTable v-else>
      <template #head>
        <th class="border border-border-color px-1.5 py-1 text-left w-24">Type</th>
        <th class="border border-border-color px-1.5 py-1 text-left">Description</th>
        <th class="border border-border-color px-1.5 py-1 text-left w-52">Fields</th>
        <th class="border border-border-color px-1.5 py-1 text-left">Default field values</th>
        <th class="border border-border-color px-1.5 py-1 text-left w-[19rem]">Default operands</th>
        <th class="border border-border-color px-1.5 py-1 w-8" />
      </template>
      <template #body>
        <tr v-for="(type, index) in isa.instruction_types" :key="index">
          <td class="border border-border-color p-1">
            <n-input
              size="small"
              class="font-mono"
              :value="type.type"
              @update:value="(value: string) => (type.type = value.trim())"
            />
          </td>
          <td class="border border-border-color p-1">
            <n-input
              size="small"
              placeholder="Register-type instruction"
              :value="type.description"
              @update:value="(value: string) => (type.description = value)"
            />
          </td>
          <td class="border border-border-color p-1">
            <n-select
              size="small"
              multiple
              clearable
              placeholder="Fields used by this type"
              :value="type.fields"
              :options="fieldOptions"
              :max-tag-count="6"
              @update:value="(value: string[]) => (type.fields = value)"
            />
          </td>
          <td class="border border-border-color p-1">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div v-for="field in type.fields" :key="field" class="flex items-center gap-1">
                <n-text depth="3" class="font-mono text-[10px]">{{ field }}</n-text>
                <n-input-number
                  size="small"
                  class="w-16"
                  clearable
                  :show-button="false"
                  placeholder="—"
                  :min="0"
                  :value="type.default_field_values?.[field]"
                  @update:value="(value: number | null) => setDefaultValue(type, field, value)"
                />
              </div>
              <n-text v-if="type.fields.length === 0" depth="3" class="text-[10px]">
                Pick fields first.
              </n-text>
            </div>
          </td>
          <td class="border border-border-color p-1 w-[19rem]">
            <ISAOperandList :operands="operandsOf(type)" :field-options="fieldOptions" />
          </td>
          <td class="border border-border-color text-center">
            <n-popconfirm @positive-click="removeType(index)">
              <template #trigger>
                <n-button size="tiny" quaternary type="error">
                  <n-icon :size="14"><IconTrash /></n-icon>
                </n-button>
              </template>
              Remove type "{{ type.type }}"? Instructions keep working but lose the link.
            </n-popconfirm>
          </td>
        </tr>
      </template>
    </SettingsTable>
  </div>
</template>