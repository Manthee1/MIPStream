<script setup lang="ts">
/** @format */

/**
 * Shared table chrome for the settings pages (task -3709): one class set so
 * every page renders the same compact, token-bordered table with an
 * element-tinted header row. Cells (th/td) are page-owned slot content; only
 * the table skeleton lives here.
 */
</script>

<template>
  <div class="overflow-x-auto">
    <table class="w-full text-xs border-collapse">
      <thead>
        <tr class="bg-element">
          <slot name="head" />
        </tr>
      </thead>
      <tbody>
        <slot name="body" />
      </tbody>
    </table>
  </div>
</template>