/** @format */

import type { Point, ViewportTransform } from "./types";
import type { SceneRect } from "@/shared/utils/geometry";

/** Lowest interactive zoom (wheel and programmatic changes alike). */
export const MIN_ZOOM = 0.1;
/** Highest interactive zoom. */
export const MAX_ZOOM = 5;
/** Fitting never magnifies a small diagram beyond 1:1. */
export const MAX_FIT_ZOOM = 1;
/** Screen margin kept around fitted content, in container pixels. */
export const FIT_PADDING_PX = 32;
/** Zoom of a freshly centred empty canvas. */
export const DEFAULT_ZOOM = 1;

/** Clamps a zoom factor into the interactive zoom range. */
export function clampZoom(zoom: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
}

/**
 * Stage position (container pixels) that puts the given scene point at the
 * canvas centre — the exact inverse of `screenToScene` (pointer.ts).
 */
export function stagePositionFor(
  transform: { centerX: number; centerY: number; zoom: number },
  viewportWidth: number,
  viewportHeight: number
): Point {
  return {
    x: viewportWidth / 2 - transform.centerX * transform.zoom,
    y: viewportHeight / 2 - transform.centerY * transform.zoom,
  };
}

/**
 * The transform that shows the whole content rect inside a canvas of the
 * given size: the content centre under the canvas centre, a fixed pixel
 * margin around it, and the zoom clamped to the interactive range — never
 * magnifying a small diagram past 1:1.
 */
export function fitTransform(
  bounds: SceneRect,
  viewportWidth: number,
  viewportHeight: number
): ViewportTransform {
  const availableWidth = Math.max(1, viewportWidth - 2 * FIT_PADDING_PX);
  const availableHeight = Math.max(1, viewportHeight - 2 * FIT_PADDING_PX);

  const scale = Math.min(
    availableWidth / Math.max(1, bounds.width),
    availableHeight / Math.max(1, bounds.height)
  );

  return {
    zoom: Math.min(clampZoom(scale), MAX_FIT_ZOOM),
    centerX: bounds.x + bounds.width / 2,
    centerY: bounds.y + bounds.height / 2,
  };
}
