/** @format */

import Konva from "konva";
import type { ModuleRenderOptions, ModuleRenderOutput } from "../../types/manifest";
import type { ControlConfig } from "./index";
import { addBodyText, addModuleLabel, portPosition } from "../draw-helpers";
import { portAnchors } from "../../utils/port-math";

/** Vertical margin around the top/bottom signal pins. */
const VERTICAL_PADDING = 12;
/** Corner radius for the control unit's rounded silhouette. */
const CORNER_RADIUS = 8;
/** Signal-label inset from the output pin (labels end this many units before it). */
const LABEL_INSET = 6;
/** Width budget for a signal label (long names wrap, like pin labels elsewhere). */
const LABEL_WIDTH = 40;

/**
 * Control Unit symbol: a tall, thin rounded block. The opcode enters on the
 * left edge and the signal outputs leave on the right edge, so the body's
 * width is exactly the port span (thinner than the generic padded rectangle).
 * Every output pin carries its signal's name right-aligned beside it (task
 * -87) — the signal list is the module's whole interface, so the names
 * belong on the symbol, not only in hover tooltips.
 */
export function drawControlBody(
  group: Konva.Group,
  options: ModuleRenderOptions<ControlConfig>
): ModuleRenderOutput {
  const anchors = portAnchors(options.ports);
  const xs = anchors.map((a) => a.position.x);
  const ys = anchors.map((a) => a.position.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys) - VERTICAL_PADDING;
  const maxY = Math.max(...ys) + VERTICAL_PADDING;

  group.add(
    new Konva.Rect({
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
      cornerRadius: CORNER_RADIUS,
      fill: options.theme.bodyFill,
      stroke: options.theme.bodyStroke,
      strokeWidth: 1.5,
      name: "module-body",
    })
  );

  addModuleLabel(group, options, {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  });

  // Signal name beside every output pin, right-aligned against the pin —
  // the register's Q-label convention (same helper, same theme text). The
  // label is the port's own (`signal.label ?? signal.id`), so the editor's
  // signal list and the canvas always agree.
  options.ports.forEach((port) => {
    if (port.direction !== "output") return;
    const pos = portPosition(options.ports, port.id);
    addBodyText(
      group,
      pos.x - LABEL_INSET - LABEL_WIDTH,
      pos.y - 5,
      port.label ?? port.id,
      options,
      { align: "right", width: LABEL_WIDTH }
    );
  });

  return { width: maxX - minX, height: maxY - minY };
}
