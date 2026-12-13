<script setup lang="ts">
/** @format */

import { computed, nextTick, ref } from "vue";
import { parseMaskedValue } from "../utils/bit-ops";

/**
 * Click-to-edit value cell — the single editing affordance behind the
 * register-file and data-memory panels. Displays a compact formatted word;
 * a click swaps in a small raw input pre-filled with the same text. Enter
 * commits through `parseMaskedValue` (hex/bin/dec/signed/bare-hex all work),
 * Escape or blur cancels. No always-on inputs, no per-keystroke commits.
 */
const props = withDefaults(
  defineProps<{
    /** Unsigned word value to display/edit. */
    value: number;
    /** Bus width — bounds the parsed result and pads the hex form. */
    bitWidth: number;
    /** Edit/display radix (hex shows `0x` + padded digits unless `bare`). */
    format?: "hex" | "dec";
    /** Omit the `0x` prefix (classic hex-dump cells). Hex only. */
    bare?: boolean;
    /** Locked cells (e.g. $zero) render muted and never edit. */
    disabled?: boolean;
    /** Horizontal alignment of the displayed text. */
    align?: "left" | "center" | "right";
    /** Optional native tooltip. */
    title?: string;
  }>(),
  { format: "hex", bare: false, disabled: false, align: "right" },
);

const emit = defineEmits<{ (e: "commit", value: number): void }>();

const hexDigits = computed(() => Math.max(1, Math.ceil(props.bitWidth / 4)));

const editing = ref(false);
const draft = ref("");
const inputEl = ref<HTMLInputElement | null>(null);

/** Compact padded display of the current word. */
function display(): string {
  if (props.format === "dec") return String(props.value >>> 0);
  const hex = (props.value >>> 0).toString(16).padStart(hexDigits.value, "0");
  return props.bare ? hex : "0x" + hex;
}

function startEdit(event: MouseEvent): void {
  // Modifier-clicks are range/selection gestures, not edit requests.
  if (props.disabled || event.shiftKey || event.metaKey || event.ctrlKey) return;
  draft.value = display();
  editing.value = true;
  void nextTick(() => {
    inputEl.value?.focus();
    inputEl.value?.select();
  });
}

/** Enter commits; invalid input reverts silently. */
function commit(): void {
  const parsed = parseMaskedValue(draft.value, props.bitWidth);
  editing.value = false;
  if (parsed !== null && parsed !== props.value) emit("commit", parsed);
}

/** Escape or blur cancels without committing. */
function cancel(): void {
  editing.value = false;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Enter") {
    event.preventDefault();
    commit();
  } else if (event.key === "Escape") {
    event.preventDefault();
    cancel();
  }
}
</script>

<template>
  <input
    v-if="editing"
    ref="inputEl"
    v-model="draft"
    type="text"
    spellcheck="false"
    class="font-mono text-[11px] leading-4 text-primary bg-surface border border-border-color px-1 outline-none focus:border-[var(--color-primary)]"
    :class="align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'"
    :style="{ width: (Math.max(draft.length, 4) + 2) + 'ch' }"
    @keydown="onKeydown"
    @blur="cancel"
    @click.stop
    @mousedown.stop
  />
  <span
    v-else
    class="inline-block font-mono text-[11px] leading-4 tabular-nums whitespace-nowrap"
    :class="[
      align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left',
      disabled ? 'text-secondary cursor-default' : 'text-primary cursor-text',
    ]"
    :title="title"
    @click="startEdit"
  >
    {{ display() }}
  </span>
</template>
