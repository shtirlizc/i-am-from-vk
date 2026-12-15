import {
  getCardArea,
  getMarkerBounds,
  getTooltipPosition,
  rectsOverlap,
  tooltipGap,
  type Position,
  type Rect,
} from "./routes-card-position";

interface TooltipPoint {
  marker: SVGGElement;
  city: string;
}

interface OpenCard {
  marker: SVGGElement;
  side: Position["side"];
  bounds: Rect;
}

export function createRoutesTooltip(tooltip: HTMLElement, map: HTMLElement) {
  const label = tooltip.querySelector<HTMLElement>(
    "[data-route-tooltip-label]",
  );
  if (!label) return;

  tooltip.style.setProperty("--tooltip-gap", `${tooltipGap}px`);
  let hoveredPoint: TooltipPoint | undefined;
  let focusedPoint: TooltipPoint | undefined;
  let displayedPoint: TooltipPoint | undefined;
  let openCard: OpenCard | undefined;

  const hide = () => {
    delete tooltip.dataset.visible;
    displayedPoint = undefined;
  };

  const update = () => {
    const point = hoveredPoint ?? focusedPoint;
    if (!point) {
      hide();
      return;
    }

    const mapBounds = map.getBoundingClientRect();
    const area = getCardArea(
      mapBounds,
      document.documentElement.clientWidth,
      0,
    );
    const bounds = getMarkerBounds(point.marker);
    const marker = {
      left: bounds.left - mapBounds.left,
      top: bounds.top - mapBounds.top,
      right: bounds.right - mapBounds.left,
      bottom: bounds.bottom - mapBounds.top,
    };
    if (!area || !rectsOverlap(marker, area)) {
      hide();
      return;
    }

    delete tooltip.dataset.dismissed;
    if (label.textContent !== point.city) label.textContent = point.city;
    tooltip.style.maxWidth = `${area.width}px`;
    const size = { width: tooltip.offsetWidth, height: tooltip.offsetHeight };
    const position = getTooltipPosition(
      marker,
      area,
      size,
      openCard?.marker === point.marker ? openCard.side : undefined,
      openCard?.bounds,
    );
    if (!position) {
      hide();
      return;
    }

    const anchor =
      position.side === "left" || position.side === "right"
        ? (marker.top + marker.bottom) / 2 - position.top
        : (marker.left + marker.right) / 2 - position.left;
    tooltip.style.left = `${position.left}px`;
    tooltip.style.top = `${position.top}px`;
    tooltip.style.setProperty("--tooltip-anchor", `${anchor}px`);
    tooltip.dataset.side = position.side;
    tooltip.dataset.visible = "";
    displayedPoint = point;
  };

  const leave = (event: PointerEvent) => {
    const nextTarget = event.relatedTarget;
    if (
      nextTarget instanceof Node &&
      (tooltip.contains(nextTarget) ||
        hoveredPoint?.marker.contains(nextTarget))
    ) {
      return;
    }
    hoveredPoint = undefined;
    update();
  };

  tooltip.addEventListener("pointerenter", () => {
    hoveredPoint = displayedPoint;
  });
  tooltip.addEventListener("pointerleave", leave);

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !displayedPoint) return;
    hoveredPoint = undefined;
    focusedPoint = undefined;
    tooltip.dataset.dismissed = "";
    hide();
  });

  return {
    trackMarker(marker: SVGGElement, city: string) {
      const point = { marker, city };
      marker.addEventListener("pointerenter", (event) => {
        if (event.pointerType === "touch") return;
        hoveredPoint = point;
        update();
      });
      marker.addEventListener("pointerleave", leave);
      marker.addEventListener("focus", () => {
        if (!marker.matches(":focus-visible")) return;
        focusedPoint = point;
        update();
      });
      marker.addEventListener("blur", () => {
        if (focusedPoint !== point) return;
        focusedPoint = undefined;
        update();
      });
    },
    reposition(card?: OpenCard) {
      openCard = card;
      update();
    },
  };
}
