<script setup lang="ts">
/** @format */

import { computed, h, ref, watch } from "vue";
import { NDataTable, type DataTableColumns, type DataTableInst } from "naive-ui";

interface MemoryRow {
  index: number;
  address: number;
  value: number;
  code: string;
  line: number;
}

const props = defineProps<{
  /** Engine-owned word storage (read-only — loads write it, never mid-run). */
  words: Uint32Array;
  bitWidth: number;
  /** Sanitized source line per instruction index ("" when unmapped). */
  code?: string[];
  /** 1-based source line number per instruction index (0 when unmapped). */
  lineNumbers?: number[];
  /** Instruction index → pipeline stage currently holding it (null = none). */
  stageByIndex?: Map<number, number> | null;
  /** Stage shorthand (id) per stage index — the row-end pill's label. */
  stageLabels?: string[];
  /** Stage display names for tooltips (indexed by stage). */
  stageNames?: string[];
  /** Host sampling counter — bumped whenever the engine updates state. */
  revision?: number;
  /** Instruction index currently at fetch — the auto-scroll target. */
  fetchIndex?: number | null;
  /** Auto-follow the fetched instruction (disabled by a manual scroll). */
  follow?: boolean;
}>();

const hexDigits = computed(() => Math.max(1, Math.ceil(props.bitWidth / 4)));

/** Compact rows + wide horizontal padding so columns breathe when room allows. */
const density = {
  thPaddingSmall: "3px 14px",
  tdPaddingSmall: "0 14px",
  lineHeight: "16px",
  borderColor: "transparent",
  thColor: "transparent",
  thFontWeight: "600",
};

/** Muted, uppercase column header label. */
function head(label: string): ReturnType<typeof h> {
  return h("span", { class: "text-[10px] uppercase tracking-wider text-secondary" }, label);
}

const rows = computed<MemoryRow[]>(() => {
  void props.revision;
  const code = props.code;
  const lineNumbers = props.lineNumbers;
  const out: MemoryRow[] = [];
  for (let i = 0; i < props.words.length; i++) {
    out.push({
      index: i,
      address: i * 4,
      value: props.words[i],
      code: code?.[i] ?? "",
      line: lineNumbers?.[i] ?? 0,
    });
  }
  return out;
});

/**
 * The stage shorthand pill rendered at a highlighted row's right end — the
 * same mark the code editor shows at the line's right end (generated CSS
 * classes, shared colors). Empty when the row is not currently held.
 */
function renderStageMark(index: number): string | ReturnType<typeof h> {
  void props.revision;
  void props.stageByIndex;
  void props.stageLabels;
  const stage = props.stageByIndex?.get(index);
  const label = stage === undefined ? undefined : props.stageLabels?.[stage];
  if (stage === undefined || label === undefined) return "";
  return h(
    "span",
    {
      class: `mipstream-stage-mark mipstream-stage-mark-${stage}`,
      title: props.stageNames?.[stage] ?? label,
    },
    label,
  );
}

const columns = computed<DataTableColumns<MemoryRow>>(() => {
  void props.revision;
  void props.stageByIndex;
  const hasStages = (props.stageLabels?.length ?? 0) > 0;
  const list: DataTableColumns<MemoryRow> = [
    {
      title: () => head("Address"),
      key: "address",
      width: 96,
      render: (row) => h("span", { class: "font-mono text-[11px] text-secondary" }, "0x" + (row.address >>> 0).toString(16).padStart(8, "0")),
    },
    {
      title: () => head("Hex"),
      key: "value",
      width: 112,
      render: (row) => h("span", { class: "font-mono text-[11px]" }, "0x" + row.value.toString(16).padStart(hexDigits.value, "0")),
    },
    {
      title: () => head("Code"),
      key: "code",
      minWidth: 160,
      ellipsis: { tooltip: true },
      render: (row) =>
        h("span", { class: "font-mono text-[11px]" }, row.line > 0 ? `#${row.line}: ${row.code}` : row.code),
    },
  ];
  if (hasStages) {
    list.push({
      title: () => head("Stage"),
      key: "stage",
      width: 64,
      align: "right",
      render: (row) => renderStageMark(row.index),
    });
  }
  return list;
});

/**
 * Stage-colored row wash (generated CSS class + stage-name tooltip) for the
 * words a pipeline stage currently holds. Rebuilt whenever the sampled stage
 * map changes so the table re-renders with fresh highlights.
 */
const rowPropsFor = computed(() => {
  void props.revision;
  void props.stageByIndex;
  const stageByIndex = props.stageByIndex;
  const stageNames = props.stageNames ?? [];
  return ({ index, code }: MemoryRow): { class?: string; title?: string } => {
    const stage = stageByIndex?.get(index);
    if (stage === undefined) return {};
    const name = stageNames[stage] ?? `Stage ${stage + 1}`;
    return {
      class: `mipstream-stage-row mipstream-stage-row-${stage}`,
      title: code ? `${name} — ${code}` : name,
    };
  };
});

// ------------------------------------------------------------- auto-scroll

const tableRef = ref<DataTableInst | null>(null);

/** Keep the fetch instruction in view while following. */
watch(
  () => [props.fetchIndex, props.follow] as const,
  () => {
    if (props.follow !== true) return;
    const index = props.fetchIndex;
    if (index === null || index === undefined || index < 0) return;
    tableRef.value?.scrollTo({ index, position: "top" });
  },
);
</script>

<template>
  <div class="h-full bg-surface">
    <n-data-table
      ref="tableRef"
      :columns="columns"
      :data="rows"
      :row-props="rowPropsFor"
      :theme-overrides="density"
      size="small"
      :bordered="false"
      virtual-scroll
      :min-row-height="18"
      flex-height
      class="h-full"
    />
  </div>
</template>

