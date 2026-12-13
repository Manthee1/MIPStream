<script setup lang="ts">
import { computed } from 'vue';
import { NButton, NText, NTooltip } from 'naive-ui';
import { IconZoomScan } from '@tabler/icons-vue';
import { ViewportState, PlacementState } from '../core/types';
import { getManifest } from '@/shared/manifestRegistry';
import { getActiveDesigner } from '../core/designer-bridge';

const props = defineProps<{
  viewport: ViewportState;
  placement: PlacementState | null;
  routing: boolean;
}>();

/** Human-readable label of the module currently being placed. */
const placementLabel = computed(() => {
  if (!props.placement) return null;
  return getManifest(props.placement.typeId)?.label ?? props.placement.typeId;
});

/** Whole scene units, or a dash when the cursor is outside the canvas. */
function formatCoordinate(value: number | null): string {
  return value === null ? '—' : String(Math.round(value));
}

const cursorX = computed(() => formatCoordinate(props.viewport.cursorX));
const cursorY = computed(() => formatCoordinate(props.viewport.cursorY));

/** Re-fits the active canvas so every module and wire is visible. */
function fitToContent(): void {
  getActiveDesigner()?.fitToContent();
}
</script>

<template>
  <div class="h-6 shrink-0 w-full bg-surface border-t border-border-color px-3 flex items-center justify-between">
    <div class="flex gap-4">
      <n-text depth="3" class="text-[10px] uppercase tracking-wider font-bold">
        X {{ cursorX }} Y {{ cursorY }}
      </n-text>
      <n-text v-if="placementLabel" type="primary" class="text-[10px] uppercase tracking-wider font-bold">
        Placing: {{ placementLabel }} — R: rotate · Esc: cancel
      </n-text>
      <n-text v-else-if="routing" type="primary" class="text-[10px] uppercase tracking-wider font-bold">
        Routing net — click a port or a wire to connect · Esc: cancel
      </n-text>
    </div>
    <div class="flex items-center gap-2">
      <n-text depth="3" class="text-[10px] uppercase tracking-wider font-bold">
        Zoom: {{ Math.round(viewport.zoom * 100) }}%
      </n-text>
      <n-tooltip placement="top">
        <template #trigger>
          <n-button secondary size="tiny" class="!rounded-none" @click="fitToContent">
            <component :is="IconZoomScan" size="14" />
          </n-button>
        </template>
        Fit to view
      </n-tooltip>
    </div>
  </div>
</template>
