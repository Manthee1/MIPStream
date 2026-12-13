<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { NButton, NDropdown, NEmpty, NIcon, NTag, NText } from 'naive-ui';
import { IconAlertTriangle, IconArrowsDown, IconBinary, IconDatabaseImport } from '@tabler/icons-vue';
import { toggleComment } from '@codemirror/commands';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import { useProjectStore } from '../../stores/projectStore';
import { useSimulationStore } from '../../stores/simulationStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { getProgramCounter, useSimulation } from '../../composables/useSimulation';
import { useCodeMirror } from '../../composables/useCodeMirror';
import EditorStatusBar, { type LiveStats } from './EditorStatusBar.vue';
import {
  breakpointLinesField,
  buildAssemblySupport,
  buildEditorSettings,
  findLabelDefinitions,
  formatAssembly,
  liveAssemblyField,
  readEditorSettings,
  setBreakpointLines,
  setCurrentInstructionLine,
  setEncodingGutterEnabled,
  setStageInstructionLines,
  toggleBreakpointLine,
  type SimulationKeymapActions,
  type StageLineMark,
} from '../language';
import { ensureStageHighlightStyles, stageByInstruction } from '../../shared/utils/stage-highlight';
import type { AssemblerDiagnostic } from '../../shared/utils/errors';

/**
 * Assembly editor panel. The CodeMirror 6 instance is the permanent
 * foundation; the ISA-driven support bundle (highlighting, inline lint,
 * autocomplete, go-to-definition, current-instruction highlight) attaches
 * through `useCodeMirror`'s support compartment.
 *
 * - Binds the mapped `ProjectEditor`'s `sourceCode` (two-way; edits mark the
 *   project unsaved).
 * - Editor-scoped simulation hotkeys (F5–F10) stay alive while the caret is
 *   in the editor — the global bare-key handler skips text-entry targets.
 * - Assemble/Load button surfaces the control state machine's Load action
 *   next to the code it applies to; a "modified" chip + Reload state appear
 *   while the loaded program no longer matches the source.
 * - Diagnostics strip renders this editor's assembler diagnostics (line +
 *   column range, click-to-reveal) and load errors; other mapped editors'
 *   diagnostics are shown grouped under their editor name. Clicking a row
 *   reveals the position in the editor.
 * - The current-instruction highlight follows the live PC mapped through
 *   the load-time `pcLineMap` while a program is loaded.
 */

const props = withDefaults(defineProps<{ editorId?: string }>(), { editorId: 'main' });

const projectStore = useProjectStore();
const simulationStore = useSimulationStore();
const settingsStore = useSettingsStore();
const { loadProgram, startProgram, pauseProgram, restartProgram, stepProgram, programIsStale, runToLine } = useSimulation();

/**
 * Editor-scoped simulation hotkeys (F5 Start/Resume, F6 Pause, F7 Load,
 * F9 Restart, F10 Step) — bound inside CodeMirror so they stay alive while
 * the caret is in the editor (the global bare-key handler skips
 * text-entry targets) and F5 can never fall through to the browser's
 * page reload.
 */
const simulationActions: SimulationKeymapActions = {
    load: loadProgram,
    start: startProgram,
    pause: pauseProgram,
    restart: restartProgram,
    step: stepProgram,
};

const editorEntry = computed(() =>
  projectStore.currentProject?.software.editors.find((entry) => entry.id === props.editorId));

const editorName = computed(() => editorEntry.value?.name ?? props.editorId);

const container = ref<HTMLDivElement | null>(null);

/** The project's ISA definition drives the whole support bundle. */
const isaConfig = computed(() =>
  projectStore.currentProject?.architecture?.configuration?.isa);

// ------------------------------------------------------------ status state

/** Cursor position (1-based) sampled from view updates. */
const cursorLine = ref(1);
const cursorColumn = ref(1);
/** Verdict of the last live-assembly pass (null until the first pass lands). */
const liveStats = ref<LiveStats | null>(null);

/**
 * Reactive bridge for per-view state: the cursor position on selection/doc
 * moves, and the live-assembly verdict whenever the debounced lint pass
 * lands its result in `liveAssemblyField` (one `assemble()` per edit feeds
 * lint, this bar and later the encoding gutter). Values are field-compared
 * so unrelated updates stay render-free.
 */
function handleUpdate(update: ViewUpdate): void {
  if (update.docChanged || update.selectionSet) {
    const head = update.state.selection.main.head;
    const line = update.state.doc.lineAt(head);
    cursorLine.value = line.number;
    cursorColumn.value = head - line.from + 1;
  }

  // Breakpoint gutter toggles land as a field change — mirror the new set
  // into the store (the run loop resolves it to instruction indices).
  const bpBefore = update.startState.field(breakpointLinesField, false);
  const bpAfter = update.state.field(breakpointLinesField, false);
  if (bpAfter !== undefined && bpBefore !== bpAfter) {
    simulationStore.setBreakpoints(props.editorId, [...bpAfter]);
  }

  const result = update.state.field(liveAssemblyField, false);
  if (result === null || result === undefined) return;
  const wordBytes = Math.max(1, Math.ceil((isaConfig.value?.total_bits ?? 32) / 8));
  const next: LiveStats = {
    ok: result.ok,
    instructionCount: result.instructions.length,
    byteCount: result.instructions.length * wordBytes + result.memory.length,
    errorCount: result.diagnostics.length,
  };
  const current = liveStats.value;
  if (
    current === null
    || current.ok !== next.ok
    || current.instructionCount !== next.instructionCount
    || current.byteCount !== next.byteCount
    || current.errorCount !== next.errorCount
  ) {
    liveStats.value = next;
  }
}

const { view, setDoc, setSupport, setSettings, revealPosition } = useCodeMirror({
  container,
  initialDoc: () => editorEntry.value?.sourceCode ?? '',
  onDocChange: (doc: string) => {
    const entry = editorEntry.value;
    if (entry && entry.sourceCode !== doc) {
      entry.sourceCode = doc;
      projectStore.markUnsaved();
    }
  },
  onUpdate: handleUpdate,
  support: () => (isaConfig.value ? buildAssemblySupport(isaConfig.value, simulationActions) : []),
});

// Pull external source changes into the editor (project switch / restored
// entry). User edits round-trip as no-ops (setDoc skips identical documents).
watch(() => editorEntry.value?.sourceCode, (source) => {
  if (source !== undefined) setDoc(source);
});

// An ISA edit (settings commit) swaps the support bundle in place — the
// document state, history and selection survive the reconfigure.
watch(isaConfig, (config) => {
  setSupport(config ? buildAssemblySupport(config, simulationActions) : []);
});

// ------------------------------------------------------- editor conveniences

/** Follow-PC auto-scroll: keep the fetch line centered while running. */
const followPc = ref(false);
/** Machine-code encoding gutter visibility. */
const showEncoding = ref(true);
/** Manual context menu state (right-click). */
const contextMenu = reactive({ show: false, x: 0, y: 0, pos: 0, line: 1 });

let lastFollowedLine: number | null = null;

function toggleEncoding(): void {
  showEncoding.value = !showEncoding.value;
  if (view.value && isaConfig.value) setEncodingGutterEnabled(view.value, showEncoding.value, isaConfig.value);
}

/** Content-compared line lists — keeps the store↔field bridge loop-free. */
function sameLines(a: readonly number[] | undefined, b: readonly number[] | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

// Breakpoint bridge: store → editor (seed/replace the field; replays when
// the view comes into existence).
watch(
  [() => simulationStore.breakpoints[props.editorId], view],
  ([lines]) => {
    const editor = view.value;
    if (!editor) return;
    const current = editor.state.field(breakpointLinesField, false);
    if (sameLines(current, lines)) return;
    editor.dispatch({ effects: setBreakpointLines.of(lines ?? []) });
  },
  { immediate: true },
);

// Editor settings plumbing — read the flat settings store, map to CM
// extensions, apply through the settings compartment (font size, indent,
// wrap). No settings rows exist yet; the defaults apply.
watch(
  () => [
    settingsStore.editorFontSize,
    settingsStore.editorTabSize,
    settingsStore.editorInsertSpaces,
    settingsStore.editorWordWrap,
  ],
  () => setSettings(buildEditorSettings(readEditorSettings(settingsStore.$state as unknown as Record<string, unknown>))),
  { immediate: true },
);

// ------------------------------------------------------------ context menu

const contextMenuOptions = [
  { label: 'Cut', key: 'cut' },
  { label: 'Copy', key: 'copy' },
  { label: 'Paste', key: 'paste' },
  { label: 'Select All', key: 'select-all' },
  { type: 'divider' as const, key: 'd1' },
  { label: 'Toggle Comment', key: 'toggle-comment' },
  { label: 'Format Document', key: 'format' },
  { label: 'Go to Definition', key: 'goto-definition' },
  { type: 'divider' as const, key: 'd2' },
  { label: 'Toggle Breakpoint', key: 'toggle-breakpoint' },
  { label: 'Run to Cursor', key: 'run-to-cursor' },
  { type: 'divider' as const, key: 'd3' },
  { label: 'Load Program (F7)', key: 'load' },
];

function openContextMenu(event: MouseEvent): void {
  const editor = view.value;
  if (!editor) return;
  const coords = editor.posAtCoords({ x: event.clientX, y: event.clientY });
  contextMenu.pos = coords ?? editor.state.selection.main.head;
  contextMenu.line = editor.state.doc.lineAt(contextMenu.pos).number;
  contextMenu.x = event.clientX;
  contextMenu.y = event.clientY;
  contextMenu.show = true;
}

function selectedText(): string {
  const editor = view.value;
  if (!editor) return '';
  const { from, to } = editor.state.selection.main;
  return editor.state.sliceDoc(from, to);
}

async function onContextSelect(key: string): Promise<void> {
  const editor = view.value;
  contextMenu.show = false;
  if (!editor) return;
  switch (key) {
    case 'cut': {
      const text = selectedText();
      if (text !== '') {
        void navigator.clipboard?.writeText(text);
        const { from, to } = editor.state.selection.main;
        editor.dispatch({ changes: { from, to } });
      }
      break;
    }
    case 'copy':
      void navigator.clipboard?.writeText(selectedText());
      break;
    case 'paste': {
      try {
        const text = await navigator.clipboard.readText();
        const { from, to } = editor.state.selection.main;
        editor.dispatch({ changes: { from, to, insert: text } });
      } catch {
        // Clipboard read denied — nothing to paste.
      }
      break;
    }
    case 'select-all':
      editor.dispatch({ selection: { anchor: 0, head: editor.state.doc.length } });
      break;
    case 'toggle-comment':
      toggleComment(editor);
      break;
    case 'format': {
      const formatted = formatAssembly(editor.state.doc.toString());
      if (formatted !== editor.state.doc.toString()) {
        editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: formatted } });
      }
      break;
    }
    case 'goto-definition':
      gotoDefinitionAt(contextMenu.pos);
      break;
    case 'toggle-breakpoint':
      editor.dispatch({ effects: toggleBreakpointLine.of(contextMenu.line) });
      break;
    case 'run-to-cursor':
      runToLine(contextMenu.line);
      break;
    case 'load':
      loadProgram();
      break;
  }
}

/** Jumps to the label definition for the word at `pos` (editor-local). */
function gotoDefinitionAt(pos: number): void {
  const editor = view.value;
  if (!editor) return;
  const word = editor.state.wordAt(pos);
  if (!word) return;
  const name = editor.state.sliceDoc(word.from, word.to);
  if (!/^[A-Za-z_]\w*$/.test(name)) return;
  const line = findLabelDefinitions(editor.state.doc.toString()).get(name);
  if (line === undefined) return;
  const target = editor.state.doc.line(line);
  editor.dispatch({
    selection: { anchor: target.from },
    effects: EditorView.scrollIntoView(target.from, { y: 'center' }),
  });
}

function handleLoad(): void {
  loadProgram();
}

// ------------------------------------------------------------- diagnostics

const diagnostics = computed(() => simulationStore.assemblerDiagnostics);
const loadErrors = computed(() => simulationStore.loadErrors);
const hasIssues = computed(() => diagnostics.value.length > 0 || loadErrors.value.length > 0);

/** This editor's diagnostics — click-to-reveal rows. */
const ownDiagnostics = computed(() =>
  diagnostics.value.filter((diag) => diag.editorId === props.editorId));

/**
 * Other mapped editors' diagnostics, grouped under the owning editor's
 * name. Every strip consumes the plan-level report, so multi-editor
 * projects show sibling errors here; navigation stays editor-local.
 */
const otherDiagnosticGroups = computed(() => {
  const editors = projectStore.currentProject?.software.editors;
  const groups: { editorId: string; name: string; items: AssemblerDiagnostic[] }[] = [];
  for (const diag of diagnostics.value) {
    if (diag.editorId === props.editorId) continue;
    let group = groups.find((candidate) => candidate.editorId === diag.editorId);
    if (group === undefined) {
      group = {
        editorId: diag.editorId,
        name: editors?.find((entry) => entry.id === diag.editorId)?.name ?? diag.editorId,
        items: [],
      };
      groups.push(group);
    }
    group.items.push(diag);
  }
  return groups;
});

function revealDiagnostic(diag: AssemblerDiagnostic): void {
  revealPosition(diag.line, diag.columnStart, diag.columnEnd);
}

// -------------------------------------------------------------- stale state

/**
 * True when the loaded program no longer matches the editor sources — the
 * chip and the Load button's Reload state. `programIsStale` reads the
 * session (outside Vue reactivity), so the reactive mirrors it depends on
 * are touched here to arm re-evaluation: a load report, a status flip or
 * any editor edit.
 */
const stale = computed(() => {
  void simulationStore.loadedPrograms;
  void simulationStore.status;
  return programIsStale();
});

// ------------------------------------------------ current-instruction lines

/** This editor's instruction-index → source-line map from the last load. */
const pcLineMap = computed(() => simulationStore.loadedPrograms[props.editorId]?.pcLineMap);

/** Configured pipeline stages (empty when the netlist tracks no pipeline). */
const stageList = computed(() => {
  const pipeline = projectStore.currentProject?.architecture?.configuration?.pipeline;
  return pipeline?.enabled === true ? pipeline.stages : [];
});

/** First stage with instruction identity (the start-boundary convention). */
const startStage = computed(() => {
  const pipeline = projectStore.currentProject?.architecture?.configuration?.pipeline;
  const boundary = pipeline?.startStageBoundary;
  if (boundary === undefined) return 0;
  const found = pipeline?.stages.findIndex((stage) => stage.id === boundary) ?? -1;
  return found >= 0 ? found : 0;
});

// The stage color classes are generated CSS — one rule set per stage count.
watch(() => stageList.value.length, (count) => ensureStageHighlightStyles(count), { immediate: true });

let highlightedLine: number | null = null;
let highlightedStagesKey = '';

/** Fetch instruction's source line (the PC-mapped line) — follow-PC target. */
function followLine(): number | null {
  const map = pcLineMap.value;
  if (map === undefined) return null;
  const pc = getProgramCounter();
  if (pc === null) return null;
  const index = pc >>> 2;
  return index >= 0 && index < map.length ? map[index] : null;
}

/**
 * While a program is loaded: with a tracked pipeline every stage's current
 * instruction line is highlighted in that stage's deterministic color (the
 * occupancy "snake" mapped through the load-time `pcLineMap`); without
 * tracking (single-cycle / generic netlists) the fetch line alone keeps the
 * plain highlight. The store mirrors the occupancy with the cycle count it
 * already ticks once per animation frame, so no extra sampling loop is
 * needed.
 */
function refreshCurrentInstruction(): void {
  const map = pcLineMap.value;
  const active =
    map !== undefined
    && (simulationStore.status === 'running'
      || simulationStore.status === 'paused'
      || simulationStore.status === 'finished');

  let line: number | null = null;
  const marks: StageLineMark[] = [];
  if (active) {
    if (stageList.value.length > 0) {
      for (const [index, stage] of stageByInstruction(simulationStore.stageOccupancy, startStage.value)) {
        const stageConfig = stageList.value[stage];
        if (stageConfig === undefined) continue; // stale architecture shape
        const mapped = map[index];
        if (mapped !== undefined && mapped >= 1) {
          marks.push({
            line: mapped,
            stageIndex: stage,
            label: stageConfig.id,
            name: stageConfig.name || stageConfig.id,
          });
        }
      }
    } else {
      const pc = getProgramCounter();
      if (pc !== null) {
        const index = pc >>> 2;
        if (index >= 0 && index < map.length) line = map[index];
      }
    }
  }

  const stagesKey = marks.map((mark) => `${mark.line}:${mark.stageIndex}`).join('|');
  if (stagesKey !== highlightedStagesKey) {
    highlightedStagesKey = stagesKey;
    view.value?.dispatch({ effects: setStageInstructionLines.of(marks) });
  }
  if (line !== highlightedLine) {
    highlightedLine = line;
    view.value?.dispatch({ effects: setCurrentInstructionLine.of(line) });
  }

  // Follow-PC auto-scroll: keep the fetch line centered while running; a
  // manual wheel scroll disables following (see the template host).
  if (followPc.value && simulationStore.status === 'running') {
    const follow = followLine();
    if (follow !== null && follow !== lastFollowedLine) {
      lastFollowedLine = follow;
      const doc = view.value?.state.doc;
      if (doc && follow >= 1 && follow <= doc.lines) {
        view.value?.dispatch({
          effects: EditorView.scrollIntoView(doc.line(follow).from, { y: 'center' }),
        });
      }
    }
  }
}

watch(
  [
    () => simulationStore.status,
    () => simulationStore.cycleCount,
    () => simulationStore.stageOccupancy,
    () => simulationStore.loadedPrograms,
    stageList,
    startStage,
  ],
  refreshCurrentInstruction,
);

// ------------------------------------------------------------ status chip

const statusTag = computed(() => {
  switch (simulationStore.status) {
    case 'running':
      return { label: 'Running', type: 'success' as const };
    case 'paused':
      return { label: 'Paused', type: 'info' as const };
    case 'finished':
      return {
        label: `Finished @ cycle ${simulationStore.haltedAtCycle ?? simulationStore.cycleCount}`,
        type: 'warning' as const,
      };
    case 'stopped':
      return { label: 'Stopped', type: 'default' as const };
    default:
      return null;
  }
});
</script>

<template>
  <div class="h-full bg-surface flex flex-col overflow-hidden">
    <!-- Panel header: editor name, live status, load action -->
    <div class="flex items-center gap-2 px-2 py-1 border-b border-border-color shrink-0">
      <n-text depth="3" class="text-[10px] uppercase font-mono truncate">{{ editorName }}</n-text>
      <div class="flex-1 min-w-0" />
      <n-tag
        v-if="stale"
        size="small"
        type="warning"
        :bordered="false"
        title="Source changed since the program was loaded — F5 re-assembles and runs, F7 reloads paused"
      >
        <span class="inline-flex items-center gap-1">
          <span class="w-1.5 h-1.5 rounded-full bg-current shrink-0" />
          modified
        </span>
      </n-tag>
      <n-tag v-if="statusTag" size="small" :type="statusTag.type" :bordered="false">
        {{ statusTag.label }}
      </n-tag>
      <n-button quaternary circle size="tiny" :type="showEncoding ? 'primary' : 'default'" title="Toggle machine-code lens" @click="toggleEncoding">
        <template #icon>
          <n-icon><IconBinary /></n-icon>
        </template>
      </n-button>
      <n-button quaternary circle size="tiny" :type="followPc ? 'primary' : 'default'" title="Follow the running instruction" @click="followPc = !followPc">
        <template #icon>
          <n-icon><IconArrowsDown /></n-icon>
        </template>
      </n-button>
      <n-button size="tiny" :type="stale ? 'warning' : 'primary'" @click="handleLoad" title="Assemble and Load (F7)">
        <template #icon>
          <n-icon><IconDatabaseImport /></n-icon>
        </template>
        {{ stale ? 'Reload' : 'Load' }}
      </n-button>
    </div>

    <!-- CodeMirror host -->
    <div
      v-if="editorEntry"
      ref="container"
      class="flex-1 min-h-0 overflow-hidden"
      @contextmenu.prevent="openContextMenu"
      @wheel="followPc = false"
    />
    <div v-else class="flex-1 flex items-center justify-center">
      <n-empty :description="`No editor '${editorId}' in this project`" />
    </div>

    <!-- Assembler diagnostics + load errors (click to reveal in the editor) -->
    <div v-if="hasIssues" class="shrink-0 border-t border-border-color max-h-48 overflow-y-auto">
      <div
        v-for="(diag, index) in ownDiagnostics"
        :key="`diag-${index}`"
        class="flex items-start gap-1.5 px-2 py-1 text-xs font-mono cursor-pointer hover:bg-element"
        @click="revealDiagnostic(diag)"
      >
        <n-icon size="13" class="mt-0.5 shrink-0" color="var(--color-danger)">
          <IconAlertTriangle />
        </n-icon>
        <span class="text-secondary shrink-0 tabular-nums">{{ diag.line }}:{{ diag.columnStart }}</span>
        <span class="text-primary">{{ diag.message }}</span>
      </div>
      <!-- Other mapped editors' issues: attributed, grouped, read-only -->
      <div
        v-for="group in otherDiagnosticGroups"
        :key="`other-${group.editorId}`"
        class="px-2 pb-1 text-xs font-mono border-t border-border-color"
      >
        <div class="text-secondary pt-1">
          {{ group.name }} — {{ group.items.length }} {{ group.items.length === 1 ? 'issue' : 'issues' }}
        </div>
        <div
          v-for="(diag, index) in group.items"
          :key="`other-diag-${index}`"
          class="flex items-start gap-1.5 pl-2 py-0.5"
        >
          <n-icon size="13" class="mt-0.5 shrink-0" color="var(--color-danger)">
            <IconAlertTriangle />
          </n-icon>
          <span class="text-secondary shrink-0 tabular-nums">{{ diag.line }}:{{ diag.columnStart }}</span>
          <span class="text-primary">{{ diag.message }}</span>
        </div>
      </div>
      <div
        v-for="(error, index) in loadErrors"
        :key="`load-${index}`"
        class="flex items-start gap-1.5 px-2 py-1 text-xs font-mono"
      >
        <n-icon size="13" class="mt-0.5 shrink-0" color="var(--color-danger)">
          <IconAlertTriangle />
        </n-icon>
        <span class="text-primary">{{ error }}</span>
      </div>
    </div>
    <EditorStatusBar
      v-if="editorEntry"
      :line="cursorLine"
      :column="cursorColumn"
      :stats="liveStats"
      :isa="isaConfig"
    />
    <n-dropdown
      trigger="manual"
      placement="bottom-start"
      :show="contextMenu.show"
      :x="contextMenu.x"
      :y="contextMenu.y"
      :options="contextMenuOptions"
      @select="onContextSelect"
      @clickoutside="contextMenu.show = false"
    />
  </div>
</template>

