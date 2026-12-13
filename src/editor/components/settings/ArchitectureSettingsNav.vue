<script setup lang="ts">
/** @format */

import { computed, h, type Component } from 'vue';
import { NIcon, NMenu, type MenuGroupOption, type MenuOption } from 'naive-ui';
import { SETTINGS_NAV } from './settings-nav';

const props = defineProps<{ value: string }>();

const emit = defineEmits<{
  (e: 'select', key: string): void;
}>();

function renderIcon(icon: Component) {
  return () => h(NIcon, { size: 15 }, { default: () => h(icon) });
}

/** Naive menu options straight from the nav model: group headers + items. */
const options = computed<Array<MenuOption | MenuGroupOption>>(() =>
  SETTINGS_NAV.map((group) => ({
    type: 'group' as const,
    label: group.label,
    children: group.items.map((item) => ({
      label: item.label,
      key: item.key,
      icon: renderIcon(item.icon),
    })),
  })),
);
</script>

<template>
  <n-menu
    :value="props.value"
    :options="options"
    :root-indent="18"
    :indent="14"
    @update:value="(key: string | number) => emit('select', String(key))"
  />
</template>