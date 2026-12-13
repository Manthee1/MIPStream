<script setup lang="ts">
/** @format */

import { computed } from 'vue';
import { NButton, NIcon, NInput, NInputNumber, NPopconfirm, NSelect, NTag, NText } from 'naive-ui';
import { IconPlus, IconTrash } from '@tabler/icons-vue';
import type {
  AssemblerConfig,
  InstructionConfig,
  InstructionOperandConfig,
} from '@/shared/types/isa';
import { widthMask } from '@/shared/utils/bit-ops';
import SettingsTable from '../SettingsTable.vue';
import ISAOperandList from './ISAOperandList.vue';

/**
 * ISA "Instructions" section (task -3709): an encoding matrix — one row per
 * instruction, one column per field. A cell value overrides the type default
 * (shown as the muted placeholder); clearing the input removes the override
 * and falls back to inheritance; operand-bound fields show their operand
 * position instead of an input (operand resolution wins at assemble time).
 * Fields outside the instruction's type are disabled. All controls are
 * `size="small"` — the old `tiny` selects/number inputs had no shipped
 * styles, which is why the old value rows never rendered.
 */

const props = defineProps<{ isa: AssemblerConfig }>();

const fieldOptions = computed(() =>
  props.isa.fields.map((field) => ({ label: field.label || field.field, value: field.field })),
);

const typeOptions = computed(() =>
  props.isa.instruction_types.map((type) => ({ label: type.type, value: type.type })),
);

function typeOf(instruction: InstructionConfig) {
  return props.isa.instruction_types.find((type) => type.type === instruction.type);
}

/** Operand position bound to a field, if any (operands override values). */
function operandIndexFor(instruction: InstructionConfig, field: string): number {
  return instruction.operands.findIndex((operand) => operand[0] === field);
}

/** The type's default shown as the muted placeholder for unset values. */
function inheritedValue(instruction: InstructionConfig, field: string): number | undefined {
  return typeOf(instruction)?.default_field_values?.[field];
}

function isFieldEnabled(instruction: InstructionConfig, field: string): boolean {
  const type = typeOf(instruction);
  return !type || type.fields.includes(field);
}

/** Writing sets the override; clearing removes it (back to inheritance). */
function setFieldValue(instruction: InstructionConfig, field: string, value: number | null): void {
  if (value === null) {
    delete instruction.field_values?.[field];
    return;
  }
  instruction.field_values ??= {};
  instruction.field_values[field] = value;
}

function addInstruction(): void {
  const defaultType = props.isa.instruction_types[0];
  props.isa.instruction_set_config.push({
    mnemonic: `op${props.isa.instruction_set_config.length + 1}`,
    type: defaultType?.type,
    description: '',
    operands: defaultType
      ? (defaultType.default_operands ?? []).map((operand) => [...operand] as InstructionOperandConfig)
      : [],
    field_values: defaultType ? { ...(defaultType.default_field_values ?? {}) } : {},
  });
}

function removeInstruction(index: number): void {
  props.isa.instruction_set_config.splice(index, 1);
}

/** Switching the type prefills field values and operands from its defaults. */
function setInstructionType(index: number, type: string): void {
  const instruction = props.isa.instruction_set_config[index];
  if (!instruction) return;
  instruction.type = type;
  const definition = props.isa.instruction_types.find((entry) => entry.type === type);
  if (!definition) return;
  instruction.field_values = { ...(definition.default_field_values ?? {}) };
  instruction.operands = (definition.default_operands ?? []).map(
    (operand) => [...operand] as InstructionOperandConfig,
  );
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex items-center justify-between gap-3">
      <div>
        <n-text strong class="text-sm">Instructions</n-text>
        <n-text depth="3" class="block text-xs">
          The concrete instruction set the assembler accepts. One column per field: a value overrides
          the type default (shown as the placeholder); fields bound to an operand show their
          position instead.
        </n-text>
      </div>
      <n-button size="tiny" dashed @click="addInstruction">
        <template #icon><n-icon :size="14"><IconPlus /></n-icon></template>
        Add instruction
      </n-button>
    </div>

    <n-text v-if="isa.instruction_set_config.length === 0" depth="3" class="text-xs">
      No instructions yet.
    </n-text>

    <SettingsTable v-else>
      <template #head>
        <th class="sticky left-0 z-10 bg-element border border-border-color px-1.5 py-1 text-left w-28">
          Mnemonic
        </th>
        <th class="border border-border-color px-1.5 py-1 text-left w-20">Type</th>
        <th
          v-for="field in isa.fields"
          :key="field.field"
          class="border border-border-color px-1 py-1 text-center w-14"
          :title="`${field.label} · ${field.bits} bits`"
        >
          <span class="block truncate font-mono">{{ field.field }}</span>
        </th>
        <th class="border border-border-color px-1.5 py-1 text-left">Operands</th>
        <th class="border border-border-color px-1.5 py-1 text-left">Description</th>
        <th class="border border-border-color px-1.5 py-1 w-8" />
      </template>
      <template #body>
        <tr v-for="(instruction, index) in isa.instruction_set_config" :key="index">
          <td class="sticky left-0 z-10 bg-surface border border-border-color p-1">
            <n-input
              size="small"
              class="font-mono"
              :value="instruction.mnemonic"
              @update:value="(value: string) => (instruction.mnemonic = value.trim())"
            />
          </td>
          <td class="border border-border-color p-1">
            <n-select
              size="small"
              :value="instruction.type ?? null"
              :options="typeOptions"
              placeholder="—"
              @update:value="(value: string | number | null) => value !== null && setInstructionType(index, String(value))"
            />
          </td>
          <td
            v-for="field in isa.fields"
            :key="field.field"
            class="border border-border-color p-1 text-center"
          >
            <n-tag
              v-if="operandIndexFor(instruction, field.field) >= 0"
              size="small"
              :bordered="false"
              class="font-mono"
              :title="`Set by operand ${operandIndexFor(instruction, field.field) + 1}`"
            >
              #{{ operandIndexFor(instruction, field.field) + 1 }}
            </n-tag>
            <n-input-number
              v-else
              size="small"
              class="w-full"
              clearable
              :show-button="false"
              :min="0"
              :max="widthMask(field.bits)"
              :disabled="!isFieldEnabled(instruction, field.field)"
              :placeholder="
                inheritedValue(instruction, field.field) !== undefined
                  ? String(inheritedValue(instruction, field.field))
                  : '—'
              "
              :value="instruction.field_values?.[field.field]"
              @update:value="(value: number | null) => setFieldValue(instruction, field.field, value)"
            />
          </td>
          <td class="border border-border-color p-1">
            <ISAOperandList :operands="instruction.operands" :field-options="fieldOptions" />
          </td>
          <td class="border border-border-color p-1 min-w-[12rem]">
            <n-input
              size="small"
              placeholder="Description"
              :value="instruction.description ?? ''"
              @update:value="(value: string) => (instruction.description = value)"
            />
          </td>
          <td class="border border-border-color text-center">
            <n-popconfirm @positive-click="removeInstruction(index)">
              <template #trigger>
                <n-button size="tiny" quaternary type="error">
                  <n-icon :size="14"><IconTrash /></n-icon>
                </n-button>
              </template>
              Remove "{{ instruction.mnemonic || '(unnamed)' }}"?
            </n-popconfirm>
          </td>
        </tr>
      </template>
    </SettingsTable>
  </div>
</template>