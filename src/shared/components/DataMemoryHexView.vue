<script setup lang="ts">
/** @format */

import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { toSigned } from "../utils/number";
import EditableCell from "./EditableCell.vue";

const WORDS_PER_ROW = 16;

interface RowData {
  startIndex: number;
  /** Word value per column; null when the row runs past the memory end. */
  cells: Array<number | null>;
}

const props = defineProps<{
  words: Uint32Array;
  bitWidth: number;
  revision?: number;
}>();

const emit = defineEmits<{ (e: "update"): void }>();

const hexDigits = computed(() => Math.max(1, Math.ceil(props.bitWidth / 4)));
const bytesPerWord = computed(() => Math.max(1, Math.ceil(props.bitWidth / 8)));

/** Classic hex-dump rows — 16 words each, rebuilt whenever the engine ticks. */
const rows = computed<RowData[]>(() => {
  void props.revision;
  const out: RowData[] = [];
  for (let start = 0; start < props.words.length; start += WORDS_PER_ROW) {
    const cells: Array<number | null> = [];
    for (let c = 0; c < WORDS_PER_ROW; c++) {
      const index = start + c;
      cells.push(index < props.words.length ? props.words[index] : null);
    }
    out.push({ startIndex: start, cells });
  }
  return out;
});

function addressLabel(wordIndex: number): string {
  return "0x" + ((wordIndex * 4) >>> 0).toString(16).padStart(8, "0");
}

function formatHex(value: number): string {
  return "0x" + (value >>> 0).toString(16).padStart(hexDigits.value, "0");
}

function formatBin(value: number): string {
  return "0b" + (value >>> 0).toString(2).padStart(props.bitWidth, "0");
}

// ------------------------------------------------------------------ selection

/** Anchor (first) selected word index; null when nothing is selected. */
const anchor = ref<number | null>(null);
const end = ref<number | null>(null);
const dragging = ref(false);

const selection = computed(() => {
  if (anchor.value === null) return null;
  const b = end.value ?? anchor.value;
  return { start: Math.min(anchor.value, b), end: Math.max(anchor.value, b) };
});

function isSelected(index: number): boolean {
  const sel = selection.value;
  return sel !== null && index >= sel.start && index <= sel.end;
}

/** Click selects a word; shift+click extends; drag paints a range. */
function onMouseDown(index: number, event: MouseEvent): void {
  if (event.shiftKey && anchor.value !== null) {
    end.value = index;
  } else {
    anchor.value = index;
    end.value = index;
  }
  dragging.value = true;
}

function onMouseEnter(index: number): void {
  if (dragging.value) end.value = index;
}

function endDrag(): void {
  dragging.value = false;
}

onMounted(() => window.addEventListener("mouseup", endDrag));
onBeforeUnmount(() => window.removeEventListener("mouseup", endDrag));

function commit(index: number, value: number): void {
  if (props.words[index] !== value) {
    props.words[index] = value;
    emit("update");
  }
}

// ---------------------------------------------------------------- inspector

const anchorValue = computed<number | null>(() => {
  void props.revision;
  const index = anchor.value;
  if (index === null || index >= props.words.length) return null;
  return props.words[index];
});

const selectedStyle = {
  backgroundColor: "color-mix(in srgb, var(--color-primary) 18%, transparent)",
  boxShadow: "inset 2px 0 0 var(--color-primary)",
};

/** Little-endian byte dump of the selected words (the hex-viewer reading). */
const littleEndianBytes = computed<string>(() => {
  void props.revision;
  const sel = selection.value;
  if (sel === null) return "";
  const bytes: string[] = [];
  for (let i = sel.start; i <= sel.end; i++) {
    const word = props.words[i];
    for (let b = 0; b < bytesPerWord.value; b++) {
      bytes.push(((word >>> (b * 8)) & 0xff).toString(16).padStart(2, "0"));
    }
  }
  return bytes.join(" ");
});
</script>

<template>
  <div class="h-full flex flex-col bg-surface select-none">
    <div class="flex-1 min-h-0 overflow-auto font-mono text-[11px] leading-4">
      <div v-for="row in rows" :key="row.startIndex" class="flex">
        <div class="sticky left-0 shrink-0 bg-surface text-secondary pr-3 pl-1">{{ addressLabel(row.startIndex) }}</div>
        <div class="flex-1 flex">
          <div
            v-for="(value, column) in row.cells"
            :key="row.startIndex + column"
            class="flex-1 min-w-[9ch] px-1 text-center"
            :style="value !== null && isSelected(row.startIndex + column) ? selectedStyle : undefined"
            @mousedown="onMouseDown(row.startIndex + column, $event)"
            @mouseenter="onMouseEnter(row.startIndex + column)"
          >
            <EditableCell
              v-if="value !== null"
              :value="value"
              :bit-width="bitWidth"
              format="hex"
              bare
              align="center"
              :title="addressLabel(row.startIndex + column)"
              @commit="commit(row.startIndex + column, $event)"
            />
          </div>
        </div>
      </div>
    </div>

    <div class="shrink-0 border-t border-border-color px-2 py-1 font-mono text-[10px] text-secondary">
      <template v-if="selection && anchorValue !== null">
        <div class="flex flex-wrap gap-x-4 gap-y-0.5">
          <span class="text-primary">
            {{ addressLabel(selection.start) }} → {{ addressLabel(selection.end) }} · {{ selection.end - selection.start + 1 }}
            word{{ selection.end - selection.start + 1 === 1 ? "" : "s" }}
          </span>
        </div>
        <div class="flex flex-wrap gap-x-4 gap-y-0.5 mt-0.5">
          <span>hex {{ formatHex(anchorValue) }}</span>
          <span>dec {{ anchorValue >>> 0 }}</span>
          <span>signed {{ toSigned(anchorValue, bitWidth) }}</span>
        </div>
        <div class="break-all">{{ formatBin(anchorValue) }}</div>
        <div v-if="selection.end - selection.start > 0" class="break-all mt-0.5">LE {{ littleEndianBytes }}</div>
      </template>
      <template v-else>Click a word to inspect its value in different formats.</template>
    </div>
  </div>
</template>
