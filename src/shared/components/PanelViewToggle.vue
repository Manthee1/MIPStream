<script setup lang="ts">
/** @format */

import { NRadioButton, NRadioGroup } from "naive-ui";
import type { Component } from "vue";

export interface ViewOption {
  value: string;
  label: string;
  icon: Component;
}

defineProps<{
  modelValue: string;
  options: ViewOption[];
}>();

const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();

function onSelect(value: string | number | boolean): void {
  emit("update:modelValue", String(value));
}
</script>

<template>
  <n-radio-group :value="modelValue" size="small" @update:value="onSelect">
    <n-radio-button v-for="option in options" :key="option.value" :value="option.value">
      <span class="inline-flex items-center gap-1">
        <component :is="option.icon" class="w-3.5 h-3.5" />
        <span>{{ option.label }}</span>
      </span>
    </n-radio-button>
  </n-radio-group>
</template>
