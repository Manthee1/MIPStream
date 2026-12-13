<script lang="ts">
/**
 * Assembly editor status bar — the editor's live feedback line: cursor
 * position, the last live-assembly verdict (a clean program is EXPLICITLY
 * confirmed: "Assembles · N instructions · M B" — silence was the old
 * behavior) and the ISA format name + word width. Purely presentational;
 * CodeEditor owns the state.
 */
export interface LiveStats {
    /** True when the last live-assembly pass produced no diagnostics. */
    ok: boolean;
    /** Assembled instruction words. */
    instructionCount: number;
    /** Instruction bytes plus data-image bytes. */
    byteCount: number;
    /** Diagnostic count from the last pass. */
    errorCount: number;
}
</script>

<script setup lang="ts">
import { computed } from 'vue';
import { NIcon } from 'naive-ui';
import { IconCheck, IconX } from '@tabler/icons-vue';
import type { AssemblerConfig } from '@/shared/types/isa';

const props = defineProps<{
    line: number;
    column: number;
    stats: LiveStats | null;
    isa: AssemblerConfig | undefined;
}>();

const verdict = computed(() => {
    if (props.stats === null) return null;
    return props.stats.ok
        ? {
            ok: true,
            text: `Assembles · ${props.stats.instructionCount} ${
                props.stats.instructionCount === 1 ? 'instruction' : 'instructions'
            } · ${props.stats.byteCount} B`,
        }
        : { ok: false, text: `${props.stats.errorCount} ${props.stats.errorCount === 1 ? 'error' : 'errors'}` };
});
</script>

<template>
  <div
    class="flex items-center gap-3 px-2 h-6 border-t border-border-color text-[11px] font-mono text-secondary shrink-0 overflow-hidden"
  >
    <span class="tabular-nums shrink-0">Ln {{ line }}, Col {{ column }}</span>
    <span
      v-if="verdict"
      class="flex items-center gap-1 tabular-nums shrink-0"
      :class="verdict.ok ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'"
    >
      <n-icon size="12">
        <IconCheck v-if="verdict.ok" />
        <IconX v-else />
      </n-icon>
      {{ verdict.text }}
    </span>
    <div class="flex-1 min-w-0" />
    <span v-if="isa" class="truncate shrink-0">{{ isa.format_name }} · {{ isa.total_bits }}-bit words</span>
  </div>
</template>
