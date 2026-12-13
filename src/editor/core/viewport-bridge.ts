/** @format */

import type { EditorMode, ViewportTransform } from "./types";

/**
 * In-memory viewport memory for the two diagram instances (the Design
 * editor and the Simulate viewer): the last viewport a perspective showed
 * is restored when the user switches back, instead of re-fitting. Purely
 * session-scoped — a reload forgets everything (mirrors the clipboard
 * bridge's module-level singleton pattern).
 */
const viewports = new Map<number, Partial<Record<EditorMode, ViewportTransform>>>();

/** Stores the last viewport of one project's diagram instance. */
export function rememberViewport(
  projectId: number,
  mode: EditorMode,
  transform: ViewportTransform
): void {
  viewports.set(projectId, { ...viewports.get(projectId), [mode]: transform });
}

/** The remembered viewport of one diagram instance, or null when absent. */
export function recallViewport(projectId: number, mode: EditorMode): ViewportTransform | null {
  return viewports.get(projectId)?.[mode] ?? null;
}

/**
 * Drops every remembered viewport of a project — the diagram was replaced
 * wholesale (e.g. an architecture import), so the stored viewports would
 * point at content that no longer exists.
 */
export function forgetViewports(projectId: number): void {
  viewports.delete(projectId);
}
