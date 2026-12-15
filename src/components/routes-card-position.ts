export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Area extends Rect {
  width: number;
  height: number;
}

interface Size {
  width: number;
  height: number;
}

type Side = "right" | "left" | "top" | "bottom";

export interface Position {
  left: number;
  top: number;
  side: Side | "overlap";
}

type AdjacentPosition = Position & { side: Side };

const cardPointerBottomOffset = 24;
export const tooltipGap = 12;

const oppositeSides: Record<Side, Side> = {
  right: "left",
  left: "right",
  top: "bottom",
  bottom: "top",
};

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(value, max));

export function getMarkerBounds(marker: SVGGElement) {
  const target = marker.querySelector(".route-marker__target");
  return (target ?? marker).getBoundingClientRect();
}

export function getCardArea(
  map: Rect,
  viewportWidth: number,
  padding = 16,
): Area | null {
  // Coordinates are local to the map; only horizontal clipping matters.
  const left = Math.ceil(Math.max(0, -map.left) + padding);
  const top = padding;
  const right = Math.floor(
    Math.min(map.right, viewportWidth) - map.left - padding,
  );
  const bottom = Math.floor(map.bottom - map.top - padding);

  if (right <= left || bottom <= top) return null;

  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}

function getAdjacentPositions(
  marker: Rect,
  area: Area,
  size: Size,
  gap: number,
): AdjacentPosition[] {
  const centeredLeft = clamp(
    (marker.left + marker.right - size.width) / 2,
    area.left,
    area.right - size.width,
  );
  const centeredTop = clamp(
    (marker.top + marker.bottom - size.height) / 2,
    area.top,
    area.bottom - size.height,
  );
  return [
    { side: "right", left: marker.right + gap, top: centeredTop },
    { side: "left", left: marker.left - gap - size.width, top: centeredTop },
    { side: "top", left: centeredLeft, top: marker.top - gap - size.height },
    { side: "bottom", left: centeredLeft, top: marker.bottom + gap },
  ];
}

function fitsInArea({ left, top }: Position, size: Size, area: Area) {
  return (
    left >= area.left &&
    top >= area.top &&
    left + size.width <= area.right &&
    top + size.height <= area.bottom
  );
}

export function rectsOverlap(first: Rect, second: Rect) {
  return (
    first.right > second.left &&
    first.left < second.right &&
    first.bottom > second.top &&
    first.top < second.bottom
  );
}

export function getCardPosition(
  marker: Rect,
  area: Area,
  size: Size,
  gap = 16,
  photoWidth = 0,
): Position {
  const candidates = getAdjacentPositions(marker, area, size, gap);
  if (photoWidth) {
    const rightSpace = area.right - marker.right - gap - size.width;
    const leftSpace = marker.left - area.left - gap - size.width;
    if (rightSpace < photoWidth && leftSpace > rightSpace) {
      [candidates[0], candidates[1]] = [candidates[1], candidates[0]];
    }
  }
  const position = candidates.find((candidate) =>
    fitsInArea(candidate, size, area),
  );
  if (position?.side === "left" || position?.side === "right") {
    const markerCenter = (marker.top + marker.bottom) / 2;
    return {
      ...position,
      top: clamp(
        markerCenter - size.height + cardPointerBottomOffset,
        area.top,
        area.bottom - size.height,
      ),
    };
  }

  return (
    position ?? {
      side: "overlap",
      left: clamp(candidates[0].left, area.left, area.right - size.width),
      top: candidates[0].top,
    }
  );
}

export function getTooltipPosition(
  marker: Rect,
  area: Area,
  size: Size,
  cardSide: Position["side"] = "overlap",
  cardBounds?: Rect,
): AdjacentPosition | undefined {
  const preferred = cardSide === "overlap" ? "left" : oppositeSides[cardSide];
  const candidates = getAdjacentPositions(marker, area, size, tooltipGap);
  candidates.sort(
    (first, second) =>
      Number(second.side === preferred) - Number(first.side === preferred),
  );
  const fits = (position: AdjacentPosition) =>
    fitsInArea(position, size, area) &&
    (!cardBounds ||
      !rectsOverlap(
        {
          left: position.left,
          top: position.top,
          right: position.left + size.width,
          bottom: position.top + size.height,
        },
        cardBounds,
      ));

  for (const candidate of candidates) {
    if (fits(candidate)) return candidate;
    if (!cardBounds || !fitsInArea(candidate, size, area)) continue;

    const lateral = candidate.side === "left" || candidate.side === "right";
    const axis = lateral ? "top" : "left";
    const end = lateral ? "bottom" : "right";
    const length = lateral ? size.height : size.width;
    const anchor = (marker[axis] + marker[end]) / 2;
    const offsets = [cardBounds[axis] - length, cardBounds[end]];
    offsets.sort(
      (first, second) =>
        Math.abs(first - candidate[axis]) - Math.abs(second - candidate[axis]),
    );
    for (const offset of offsets) {
      const shifted = { ...candidate, [axis]: offset };
      if (anchor >= offset && anchor <= offset + length && fits(shifted)) {
        return shifted;
      }
    }
  }
}
