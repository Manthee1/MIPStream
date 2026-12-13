<script setup lang="ts">
/** @format */
import { computed, h } from "vue";
import { NDataTable, type DataTableColumns } from "naive-ui";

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
}>();

const hexDigits = computed(() => Math.max(1, Math.ceil(props.bitWidth / 4)));

/** Compact rows + wide horizontal padding so columns breathe when room allows. */
const density = {
  thPaddingSmall: "4px 14px",
  tdPaddingSmall: "1px 14px",
  lineHeight: "18px",
};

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
      title: "Address",
      key: "address",
      width: 104,
      render: (row) => "0x" + (row.address >>> 0).toString(16).padStart(8, "0"),
    },
    {
      title: "Hex",
      key: "value",
      width: 122,
      render: (row) => "0x" + row.value.toString(16).padStart(hexDigits.value, "0"),
    },
    {
      title: "Line",
      key: "line",
      width: 52,
      align: "right",
      render: (row) => (row.line > 0 ? String(row.line) : ""),
    },
    {
      title: "Code",
      key: "code",
      minWidth: 180,
      render: (row) => h("span", { class: "font-mono text-sm" }, row.code),
    },
  ];
  if (hasStages) {
    list.push({
      title: "Stage",
      key: "stage",
      width: 84,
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
</script>

<template>
  <div class="h-full bg-surface">
    <n-data-table
      :columns="columns"
      :data="rows"
      :row-props="rowPropsFor"
      :theme-overrides="density"
      size="small"
      :bordered="false"
      virtual-scroll
      :min-row-height="22"
      flex-height
      class="h-full"
    />
  </div>
</template>

