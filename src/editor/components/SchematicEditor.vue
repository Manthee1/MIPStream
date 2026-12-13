<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { useMessage } from 'naive-ui';
import { SchematicDesigner } from '../core/designer';
import { setActiveDesigner } from '../core/designer-bridge';
import { setSelection, bumpDocumentRevision } from '../core/selection-bridge';
import { setProblems, clearProblems } from '../core/problems-bridge';
import { EditorTool, EditorMode, ViewportState, PlacementState } from '../core/types';
import { rememberViewport, recallViewport } from '../core/viewport-bridge';
import type { GridSettings } from '@/shared/types/architecture';
import { useProjectStore } from '@/stores/projectStore';
import { syncLiveArchitecture } from '@/composables/useProjectSave';
import { setHistoryAvailability } from '../core/history-bridge';
import EditorToolbar from './EditorToolbar.vue';
import EditorStatusBar from './EditorStatusBar.vue';

/** Grid defaults for projects without persisted grid settings. */
const DEFAULT_GRID_SETTINGS: GridSettings = { show: true, style: 'lines' };

/**
 * Runtime mode: 'editor' offers the full design toolset; 'viewer' mounts the
 * same canvas locked for simulation (no palette, no routing, no dragging).
 */
const props = withDefaults(defineProps<{ mode?: EditorMode }>(), { mode: 'editor' });

const canvasContainer = ref<HTMLDivElement | null>(null);
let designer: SchematicDesigner | null = null;

const projectStore = useProjectStore();
const message = useMessage();

const activeTool = ref<EditorTool>('select');
const viewport = ref<ViewportState>({ zoom: 1, cursorX: null, cursorY: null });
const placement = ref<PlacementState | null>(null);
const isRouting = ref(false);
const gridSettings = ref<GridSettings>({ ...DEFAULT_GRID_SETTINGS });

/** True once the user mutates the document (drives unmount-time syncing). */
let documentDirty = false;

/** Restyles the canvas on light/dark switches — no reload required. */
function handleThemeChange(): void {
  designer?.refreshTheme();
}

onMounted(() => {
  if (!canvasContainer.value) return;

  // Grid settings persist per-architecture; fall back to editor defaults.
  // The snap unit is fixed app-wide, so a legacy stored `size` is dropped.
  const stored = projectStore.currentProject?.architecture?.configuration?.grid;
  gridSettings.value = stored
    ? { show: stored.show ?? DEFAULT_GRID_SETTINGS.show, style: stored.style ?? DEFAULT_GRID_SETTINGS.style }
    : { ...DEFAULT_GRID_SETTINGS };

  const instance = new SchematicDesigner({
    container: canvasContainer.value,
    mode: props.mode,
    gridSettings: gridSettings.value,
    onViewportChange: (state) => {
      viewport.value = state;
    },
    onToolChange: (tool) => {
      activeTool.value = tool;
    },
    onPlacementChange: (state) => {
      placement.value = state;
    },
    onRoutingChange: (active) => {
      isRouting.value = active;
    },
    onSelectionChange: (ids) => {
      setSelection(ids);
    },
    onDocumentChange: () => {
      documentDirty = true;
      projectStore.markUnsaved();
      bumpDocumentRevision();
    },
    onProblemsChange: (issues) => {
      setProblems(issues);
    },
    onUserError: (text) => {
      message.error(text);
    },
    onHistoryChange: (canUndo, canRedo) => {
      setHistoryAvailability(canUndo, canRedo);
    },
    onConfigurationRestore: (configuration) => {
      // Undoing a settings batch restores the prior configuration so the
      // canvas and `architecture.configuration` never drift apart.
      projectStore.updateArchitecture((architecture) => {
        architecture.configuration = configuration;
      });
    },
    onEditorsRestore: (editors) => {
      // Undoing a settings batch that changed the editor set also restores
      // the prior project editors, so the software layer never drifts from
      // the committed settings.
      projectStore.updateSoftware((software) => {
        software.editors = editors;
      });
    }
  });
  designer = instance;

  // Restore the project's saved architecture onto the canvas. It is the
  // undo baseline: nothing can be undone back before it.
  const architecture = projectStore.currentProject?.architecture;
  if (architecture && (architecture.modules?.length || architecture.nets?.length)) {
    const warnings = instance.loadArchitecture(architecture, { resetHistory: true });
    if (warnings.length > 0) console.warn('Architecture restored with warnings:', warnings);
  }

  // Initial viewport: the last one this diagram instance showed this session,
  // else a fit around the whole diagram (the origin centred at 100% when the
  // canvas is empty). Applied immediately, or deferred inside the designer
  // until the canvas first has a non-zero size.
  const projectId = projectStore.currentProject?.id;
  const remembered = projectId ? recallViewport(projectId, props.mode) : null;
  if (remembered) instance.applyViewport(remembered);
  else instance.fitToContent();

  // Expose the designer to app-level flows (e.g. Ctrl+S save).
  setActiveDesigner(instance);

  // Theme switches must restyle the canvas without a reload: every Konva
  // node bakes its colors at creation, so the designer rebuilds them all.
  // `useTheme` dispatches this app-wide CustomEvent synchronously after the
  // `dark` class flips, so the fresh CSS vars are already resolvable here.
  window.addEventListener('theme-change', handleThemeChange);
});

onBeforeUnmount(() => {
  window.removeEventListener('theme-change', handleThemeChange);

  // Carry unsaved canvas edits into the project store so a perspective
  // switch (and the simulation engine) sees the live document, not the last
  // save. The project is marked unsaved; persistence stays on explicit save.
  if (documentDirty) syncLiveArchitecture();

  // Remember the last viewport of this diagram instance for the next mount
  // (in-session only — a reload falls back to the fitted perspective).
  const projectId = projectStore.currentProject?.id;
  const transform = designer?.getViewport();
  if (projectId && transform) rememberViewport(projectId, props.mode, transform);

  setActiveDesigner(null);
  setSelection([]);
  setHistoryAvailability(false, false);
  clearProblems();
  designer?.destroy();
  designer = null;
});

const handleToolChange = (tool: EditorTool) => {
  activeTool.value = tool;
  designer?.setTool(tool);
};

const handleGridSettingsChange = (settings: GridSettings) => {
  gridSettings.value = settings;
  designer?.applyGridSettings(settings);

  // Persist the settings with the architecture (marks the project unsaved).
  projectStore.updateArchitecture((architecture) => {
    architecture.configuration.grid = settings;
  });
};
</script>

<template>
  <div class="w-full h-full relative flex flex-col bg-app overflow-hidden">
    <!-- Overlay UI -->
    <EditorToolbar
      v-if="mode === 'editor'"
      :active-tool="activeTool"
      :grid-settings="gridSettings"
      @update:active-tool="handleToolChange"
      @update:grid-settings="handleGridSettingsChange"
    />

    <div
      ref="canvasContainer"
      class="flex-1 w-full min-h-0 overflow-hidden cursor-default"
    ></div>

    <EditorStatusBar :viewport="viewport" :placement="placement" :routing="isRouting" />
  </div>
</template>

<style scoped>
/* Ensure Konva container takes full space */
:deep(.konvajs-content) {
  background-color: transparent !important;
}
</style>


