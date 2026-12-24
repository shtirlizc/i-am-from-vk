const defaultZoom = 1.35;
const maxZoom = 3;
const zoomStep = 1.25;

interface Point {
  x: number;
  y: number;
}

export function createRoutesMap(
  map: HTMLElement,
  svg: SVGSVGElement,
  card: HTMLElement,
  desktop: MediaQueryList,
  reposition: () => void,
) {
  const originalViewBox = svg.getAttribute("viewBox")!;
  const { width, height } = svg.viewBox.baseVal;
  const controls = map.querySelector<HTMLElement>(".routes__zoom")!;
  const plus = controls.querySelector<HTMLButtonElement>('[data-zoom="in"]')!;
  const minus = controls.querySelector<HTMLButtonElement>('[data-zoom="out"]')!;
  const reset = controls.querySelector<HTMLButtonElement>(
    '[data-zoom="reset"]',
  )!;
  let zoom = defaultZoom;
  let manual = false;

  // Keep the viewport inside the artwork even when a long story grows the map.
  const minZoom = () =>
    Math.max(map.clientWidth / width, map.clientHeight / height);
  const clampZoom = (value: number) =>
    Math.max(minZoom(), Math.min(maxZoom, value));

  function setView(left: number, top: number) {
    const w = map.clientWidth / zoom;
    const h = map.clientHeight / zoom;
    const x = Math.max(0, Math.min(width - w, left));
    const minY = -cardBottom() / zoom;
    const y = Math.max(minY, Math.min(height - h, top));
    const viewBox = `${x} ${y} ${w} ${h}`;
    if (svg.getAttribute("viewBox") !== viewBox)
      svg.setAttribute("viewBox", viewBox);
    plus.disabled = zoom >= maxZoom;
    minus.disabled = zoom <= minZoom();
  }

  function cardBottom() {
    const photos = card.querySelector<HTMLElement>(".route-photos");
    // Layout offsets ignore the scale animation on the card.
    return (
      card.offsetTop +
      (photos?.offsetHeight
        ? photos.offsetTop + photos.offsetHeight
        : card.offsetHeight)
    );
  }

  function freeCenter(): Point {
    return {
      x: controls.offsetLeft / 2,
      y: (cardBottom() + map.clientHeight) / 2,
    };
  }

  function frameMarker(marker: SVGGElement) {
    const target = marker.querySelector<SVGGraphicsElement>(
      ".route-marker__target",
    );
    const bounds = (target ?? marker).getBBox();
    const center = freeCenter();
    setView(
      bounds.x + bounds.width / 2 - center.x / zoom,
      bounds.y + bounds.height / 2 - center.y / zoom,
    );
  }

  function update(marker: SVGGElement) {
    if (desktop.matches) {
      if (svg.getAttribute("viewBox") !== originalViewBox) {
        svg.setAttribute("viewBox", originalViewBox);
      }
      return;
    }
    zoom = clampZoom(zoom);
    if (manual) {
      const { x, y } = svg.viewBox.baseVal;
      setView(x, y);
    } else {
      frameMarker(marker);
    }
  }

  // Keep the same map point under the moving midpoint of a pinch.
  function transform(from: Point, to: Point, factor: number) {
    const { x, y } = svg.viewBox.baseVal;
    const previous = zoom;
    zoom = clampZoom(zoom * factor);
    setView(
      x + from.x / previous - to.x / zoom,
      y + from.y / previous - to.y / zoom,
    );
    manual = true;
  }

  function zoomBy(factor: number) {
    const center = freeCenter();
    transform(center, center, factor);
    reposition();
  }

  plus.addEventListener("click", () => zoomBy(zoomStep));
  minus.addEventListener("click", () => zoomBy(1 / zoomStep));
  reset.addEventListener("click", () => {
    manual = false;
    zoom = defaultZoom;
    reposition();
  });

  const pointers = new Map<number, PointerEvent>();

  function gesture() {
    const [a, b = a] = pointers.values();
    const rect = svg.getBoundingClientRect();
    return {
      center: {
        x: (a.clientX + b.clientX) / 2 - rect.left,
        y: (a.clientY + b.clientY) / 2 - rect.top,
      },
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    };
  }

  function capture() {
    svg.dataset.dragging = "";
    for (const id of pointers.keys()) svg.setPointerCapture(id);
  }

  svg.addEventListener("pointerdown", (event) => {
    if (desktop.matches || event.button !== 0 || pointers.size >= 2) return;
    pointers.set(event.pointerId, event);
    if (pointers.size === 2) capture();
  });

  svg.addEventListener("pointermove", (event) => {
    const start = pointers.get(event.pointerId);
    if (!start) return;
    if (svg.dataset.dragging === undefined) {
      if (
        Math.hypot(
          event.clientX - start.clientX,
          event.clientY - start.clientY,
        ) < 6
      )
        return;
      // Preserve marker clicks until a drag actually starts.
      capture();
    }
    const before = gesture();
    pointers.set(event.pointerId, event);
    const after = gesture();
    const factor =
      before.distance && after.distance ? after.distance / before.distance : 1;
    transform(before.center, after.center, factor);
  });

  function endGesture(event: PointerEvent) {
    if (!pointers.delete(event.pointerId) || pointers.size) return;
    delete svg.dataset.dragging;
    if (manual) reposition();
  }

  svg.addEventListener("pointerup", endGesture);
  svg.addEventListener("pointercancel", endGesture);
  svg.addEventListener("lostpointercapture", (event) => {
    if (event.target === svg) endGesture(event);
  });
  svg.addEventListener("pointerleave", (event) => {
    if (!svg.hasPointerCapture(event.pointerId)) endGesture(event);
  });
  desktop.addEventListener("change", () => {
    for (const id of pointers.keys()) {
      if (svg.hasPointerCapture(id)) svg.releasePointerCapture(id);
    }
    pointers.clear();
    delete svg.dataset.dragging;
    manual = false;
    reposition();
  });

  return {
    update,
    frameMarker,
    followMarker: () => {
      manual = false;
    },
  };
}
