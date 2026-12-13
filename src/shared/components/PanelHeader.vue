<script setup lang="ts">
/** @format */

defineProps<{ title: string }>();
</script>

<template>
  <div class="shrink-0 flex items-center gap-2 px-2 py-1 border-b border-border-color bg-surface">
    <span class="text-[10px] uppercase font-mono tracking-wider text-secondary truncate">{{ title }}</span>
    <div class="flex-1 min-w-0" />
    <slot />
  </div>
</template>
