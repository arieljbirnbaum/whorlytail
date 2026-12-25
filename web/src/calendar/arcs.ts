export type CardRect = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

export type ArcAnchors = {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly cx1: number;
  readonly cy1: number;
  readonly cx2: number;
  readonly cy2: number;
};

export function dependencyArcAnchors(from: CardRect, to: CardRect): ArcAnchors {
  const fromCenterX = from.left + from.width / 2;
  const toCenterX = to.left + to.width / 2;
  const fromCenterY = from.top + from.height / 2;
  const toCenterY = to.top + to.height / 2;
  const sameColumn = Math.abs(fromCenterX - toCenterX) < 12;
  if (sameColumn) {
    const curve = 36;
    if (fromCenterY <= toCenterY) {
      const x1 = fromCenterX;
      const y1 = from.top + from.height;
      const x2 = toCenterX;
      const y2 = to.top;
      return {
        x1,
        y1,
        x2,
        y2,
        cx1: x1 + curve,
        cy1: y1,
        cx2: x2 + curve,
        cy2: y2,
      };
    }
    const x1 = fromCenterX;
    const y1 = from.top;
    const x2 = toCenterX;
    const y2 = to.top + to.height;
    return {
      x1,
      y1,
      x2,
      y2,
      cx1: x1 + curve,
      cy1: y1,
      cx2: x2 + curve,
      cy2: y2,
    };
  }
  if (fromCenterX <= toCenterX) {
    const x1 = from.left + from.width;
    const y1 = fromCenterY;
    const x2 = to.left;
    const y2 = toCenterY;
    const curve = Math.max(36, Math.abs(x2 - x1) * 0.45);
    return {
      x1,
      y1,
      x2,
      y2,
      cx1: x1 + curve,
      cy1: y1,
      cx2: x2 - curve,
      cy2: y2,
    };
  }
  const x1 = from.left;
  const y1 = fromCenterY;
  const x2 = to.left + to.width;
  const y2 = toCenterY;
  const curve = Math.max(36, Math.abs(x1 - x2) * 0.45);
  return {
    x1,
    y1,
    x2,
    y2,
    cx1: x1 - curve,
    cy1: y1,
    cx2: x2 + curve,
    cy2: y2,
  };
}

export function strokeDependencyArc(
  context: CanvasRenderingContext2D,
  from: CardRect,
  to: CardRect,
  color: string,
): void {
  const anchors = dependencyArcAnchors(from, to);
  context.beginPath();
  context.moveTo(anchors.x1, anchors.y1);
  context.bezierCurveTo(
    anchors.cx1,
    anchors.cy1,
    anchors.cx2,
    anchors.cy2,
    anchors.x2,
    anchors.y2,
  );
  context.strokeStyle = color;
  context.globalAlpha = 0.55;
  context.lineWidth = 1.75;
  context.setLineDash([5, 6]);
  context.lineCap = "round";
  context.stroke();
  context.setLineDash([]);
  context.globalAlpha = 1;
}
