<script setup lang="ts">
/** @format */

import { computed, h } from "vue";
import { NDataTable, type DataTableColumns } from "naive-ui";
import { toSigned } from "../utils/number";
import { advanceRegisterNames } from "../utils/registers";
import EditableCell from "./EditableCell.vue";

interface RegisterRow {
  index: number;
  name: string;
  value: number;
  locked: boolean;
}

const props = defineProps<{
  values: Uint32Array;
  registerCount: number;
  bitWidth: number;
  revision?: number;
}>();

const emit = defineEmits<{ (e: "update"): void }>();

const rows = computed<RegisterRow[]>(() => {
  void props.revision;
  const out: RegisterRow[] = [];
  for (let i = 0; i < props.registerCount; i++) {
    out.push({
      index: i,
      name: "$" + (advanceRegisterNames[i] ?? "r" + i),
      value: i < props.values.length ? props.values[i] : 0,
      locked: i === 0,
    });
  }
  return out;
});

function commit(index: number, value: number): void {
  if (index === 0 || index >= props.values.length) return; // $zero hardwired
  if (props.values[index] !== value) {
    props.values[index] = value;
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

const columns = computed<DataTableColumns<RegisterRow>>(() => [
  { title: () => head("#"), key: "index", width: 36, align: "right", render: (row) => mono(String(row.index), true) },
  { title: () => head("Name"), key: "name", width: 84, render: (row) => mono(row.name) },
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
        disabled: row.locked,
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
    :theme-overrides="density"
    :min-row-height="18"
    flex-height
    class="h-full"
  />
</template>
