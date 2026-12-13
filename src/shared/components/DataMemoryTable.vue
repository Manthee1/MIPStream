<script setup lang="ts">
/** @format */

import { computed, h } from "vue";
import { NDataTable, type DataTableColumns } from "naive-ui";
import { toSigned } from "../utils/number";
import EditableCell from "./EditableCell.vue";

interface MemoryRow {
  index: number;
  address: number;
  value: number;
}

const props = defineProps<{
  words: Uint32Array;
  bitWidth: number;
  revision?: number;
}>();

const emit = defineEmits<{ (e: "update"): void }>();

const rows = computed<MemoryRow[]>(() => {
  void props.revision;
  const out: MemoryRow[] = [];
  for (let i = 0; i < props.words.length; i++) {
    out.push({ index: i, address: i * 4, value: props.words[i] });
  }
  return out;
});

function commit(index: number, value: number): void {
  if (props.words[index] !== value) {
    props.words[index] = value;
    emit("update");
  }
}

const density = {
  thPaddingSmall: "3px 14px",
  tdPaddingSmall: "0 14px",
  lineHeight: "16px",
  borderColor: "transparent",
  thColor: "transparent",
  thFontWeight: "600",
  tdColorStriped: "var(--bg-element)",
};

/** Muted, uppercase column header label. */
function head(label: string): ReturnType<typeof h> {
  return h("span", { class: "text-[10px] uppercase tracking-wider text-secondary" }, label);
}

function mono(text: string, muted = false): ReturnType<typeof h> {
  return h(
    "span",
    { class: muted ? "font-mono text-[11px] tabular-nums text-secondary" : "font-mono text-[11px] tabular-nums" },
    text,
  );
}

const columns = computed<DataTableColumns<MemoryRow>>(() => [
  {
    title: () => head("Address"),
    key: "address",
    width: 104,
    render: (row) => mono("0x" + (row.address >>> 0).toString(16).padStart(8, "0"), true),
  },
  {
    title: () => head("Hex"),
    key: "hex",
    width: 120,
    align: "right",
    render: (row) =>
      h(EditableCell, {
        value: row.value,
        bitWidth: props.bitWidth,
        format: "hex",
        align: "right",
        onCommit: (value: number) => commit(row.index, value),
      }),
  },
  { title: () => head("Dec"), key: "dec", width: 92, align: "right", render: (row) => mono(String(row.value >>> 0)) },
  { title: () => head("Signed"), key: "signed", width: 92, align: "right", render: (row) => mono(String(toSigned(row.value, props.bitWidth))) },
]);
</script>

<template>
  <n-data-table
    :columns="columns"
    :data="rows"
    size="small"
    :bordered="false"
    striped
    virtual-scroll
    :theme-overrides="density"
    :min-row-height="18"
    flex-height
    class="h-full"
  />
</template>
