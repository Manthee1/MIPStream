/** @format */

import type { Component } from 'vue';
import {
  IconAdjustments,
  IconBolt,
  IconFileCode,
  IconLayoutGrid,
  IconListDetails,
  IconStack2,
} from '@tabler/icons-vue';

/** Which page component the modal hosts. */
export type SettingsPageId = 'pipeline' | 'program-editors' | 'program-assembler' | 'isa';

export interface SettingsNavItem {
  /** Nav selection key (also the NMenu value). */
  key: string;
  label: string;
  /** Hosted page for this item. */
  page: SettingsPageId;
  /** ISA-only: anchor section to scroll to on the shared ISA page. */
  section?: 'fields' | 'types' | 'instructions';
  icon: Component;
}

export interface SettingsNavGroup {
  /** Level-1 header — a non-selectable category label (Discord-style). */
  label: string;
  items: SettingsNavItem[];
}

/**
 * The architecture settings sidebar model (task -3709): two-level navigation
 * — level-1 group headers, level-2 selectable items. The three ISA items
 * share one page (`isa`) and jump to its vertically stacked sections.
 */
export const SETTINGS_NAV: SettingsNavGroup[] = [
  {
    label: 'Pipeline',
    items: [{ key: 'pipeline', label: 'Stages', page: 'pipeline', icon: IconAdjustments }],
  },
  {
    label: 'Program',
    items: [
      { key: 'program/editors', label: 'Editors', page: 'program-editors', icon: IconFileCode },
      { key: 'program/assembler', label: 'Assembler', page: 'program-assembler', icon: IconBolt },
    ],
  },
  {
    label: 'ISA Definition',
    items: [
      { key: 'isa/fields', label: 'Fields & format', page: 'isa', section: 'fields', icon: IconLayoutGrid },
      { key: 'isa/types', label: 'Instruction types', page: 'isa', section: 'types', icon: IconStack2 },
      { key: 'isa/instructions', label: 'Instructions', page: 'isa', section: 'instructions', icon: IconListDetails },
    ],
  },
];

/** Flattened nav lookup by key. */
export function findSettingsNavItem(key: string): SettingsNavItem | undefined {
  for (const group of SETTINGS_NAV) {
    const item = group.items.find((candidate) => candidate.key === key);
    if (item) return item;
  }
  return undefined;
}