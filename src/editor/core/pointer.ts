/** @format */

import type Konva from "konva";
import type { Point } from "./types";

/**
 * Pure screen → scene conversion: the inverse of the stage transform. Screen
 * points are container pixels (X right, Y down); scene points are schematic
 * units in the same orientation.
 */
export function screenToScene(
  screen: Point,
  offsetX: number,
  offsetY: number,
  scale: number
): Point {
  return {
    x: (screen.x - offsetX) / scale,
    y: (screen.y - offsetY) / scale,
  };
}

/** Container-relative pointer position converted to scene (world) coordinates. */
export function pointerScenePosition(stage: Konva.Stage): Point | null {
  const pointer = stage.getPointerPosition();
  if (!pointer) return null;
  return screenToScene(pointer, stage.x(), stage.y(), stage.scaleX());
}
