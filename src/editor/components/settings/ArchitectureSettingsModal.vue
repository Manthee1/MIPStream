<script setup lang="ts">
/** @format */

import { computed, nextTick, ref, watch } from 'vue';
import { NButton, NCard, NModal, NScrollbar, NText, type ScrollbarInst } from 'naive-ui';
import { useProjectStore } from '@/stores/projectStore';
import { useArchitectureSettings } from '@/composables/useArchitectureSettings';
import { findSettingsNavItem, type SettingsPageId } from './settings-nav';
import ArchitectureSettingsNav from './ArchitectureSettingsNav.vue';
import PipelineSettings from './PipelineSettings.vue';
import AssemblerSettings from './AssemblerSettings.vue';
import EditorSettings from './EditorSettings.vue';
import ISASettings from './ISASettings.vue';

const projectStore = useProjectStore();
const { show, draft, editorDraft, warnings, commit } = useArchitectureSettings();

/** Selected sidebar key — drives the hosted page (and the ISA section). */
const activeKey = ref('pipeline');
const activePage = computed<SettingsPageId>(
  () => findSettingsNavItem(activeKey.value)?.page ?? 'pipeline',
);

/** Page scroll column: spy host and programmatic section jump target. */
const contentHost = ref<HTMLElement | null>(null);
const scrollbar = ref<ScrollbarInst | null>(null);

// Every open starts on the first page — the draft is fresh too.
watch(show, (open) => {
  if (open) activeKey.value = 'pipeline';
});

// Page switches restart from the top (ISA section jumps keep the same page
// and scroll instead, so they never hit this watcher).
watch(activePage, () => {
  void nextTick(() => scrollbar.value?.scrollTo({ top: 0 }));
});

function handleNavSelect(key: string): void {
  activeKey.value = key;
  const item = findSettingsNavItem(key);
  if (!item?.section) return;
  void nextTick(() => {
    contentHost.value
      ?.querySelector(`[data-settings-section="${item.section}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

// Scroll spy: while the ISA page is hosted, the highlighted sidebar item
// follows the section currently in view.
let spyScheduled = false;
function scheduleSpy(): void {
  if (spyScheduled) return;
  spyScheduled = true;
  requestAnimationFrame(() => {
    spyScheduled = false;
    updateActiveSection();
  });
}

function updateActiveSection(): void {
  if (activePage.value !== 'isa' || !contentHost.value) return;
  const containerTop = contentHost.value.getBoundingClientRect().top;
  let current: string | null = null;
  contentHost.value
    .querySelectorAll<HTMLElement>('[data-settings-section]')
    .forEach((section) => {
      if (section.getBoundingClientRect().top - containerTop <= 80) {
        current = section.dataset.settingsSection ?? null;
      }
    });
  if (current) activeKey.value = `isa/${current}`;
}

/**
 * Editor options from the DRAFTED editor set (not the live project) — the
 * Editors page must be able to add/remove entries and have the Assembler
 * mapping matrix react before anything is committed.
 */
const editorOptions = computed(() =>
  (editorDraft.value ?? []).map((editor) => ({
    label: editor.name || editor.id,
    value: editor.id,
  })),
);

/** Instruction-memory modules on the current architecture (std.imem). */
const memoryOptions = computed(() =>
  (projectStore.currentProject?.architecture?.modules ?? [])
    .filter((module) => module.typeId === 'std.imem')
    .map((module) => ({ id: module.designator, label: module.designator })),
);
</script>

<template>
  <n-modal
    v-model:show="show"
    :auto-focus="false"
    :mask-closable="false"
    close-on-esc
  >
    <n-card
      class="w-[min(1000px,94vw)]"
      title="Architecture Settings"
      :bordered="false"
      size="small"
      role="dialog"
      closable
      content-style="padding: 0"
      @close="show = false"
    >
      <template #header-extra>
        <n-text depth="3" class="text-xs">{{ projectStore.currentProject?.architecture?.name }}</n-text>
      </template>

      <!-- Fixed-height shell: the sidebar and footer never move; only the
           page column scrolls. -->
      <div v-if="draft && editorDraft" class="flex h-[min(720px,80vh)]">
        <div class="w-52 shrink-0 h-full overflow-y-auto border-r border-border-color bg-element py-2">
          <ArchitectureSettingsNav :value="activeKey" @select="handleNavSelect" />
        </div>

        <div ref="contentHost" class="flex-1 min-w-0 h-full">
          <n-scrollbar ref="scrollbar" class="h-full" :on-scroll="scheduleSpy">
            <div class="p-5 flex flex-col gap-5">
              <PipelineSettings v-if="activePage === 'pipeline'" :configuration="draft" />
              <EditorSettings
                v-else-if="activePage === 'program-editors'"
                :editors="editorDraft"
                :configuration="draft"
              />
              <AssemblerSettings
                v-else-if="activePage === 'program-assembler'"
                :configuration="draft"
                :editor-options="editorOptions"
                :memory-options="memoryOptions"
              />
              <ISASettings v-else :configuration="draft" />
            </div>
          </n-scrollbar>
        </div>
      </div>

      <div
        v-if="warnings.length > 0"
        class="mt-2 px-5 pt-2 border-t border-border-color flex flex-col gap-0.5"
      >
        <n-text v-for="warning in warnings" :key="warning" type="warning" class="text-xs">
          {{ warning }}
        </n-text>
      </div>

      <template #footer>
        <div class="flex justify-end gap-2">
          <n-button size="small" @click="show = false">Cancel</n-button>
          <n-button size="small" type="primary" :disabled="!draft" @click="commit">OK</n-button>
        </div>
      </template>
    </n-card>
  </n-modal>
</template>