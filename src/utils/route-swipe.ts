export function bindRouteSwipe(
  surface: HTMLElement,
  navigate: (direction: -1 | 1) => void,
) {
  const mobile = window.matchMedia("(width < 768px)");
  let start: Touch | undefined;

  surface.addEventListener(
    "touchstart",
    (event) => {
      start = undefined;
      if (!mobile.matches || event.touches.length !== 1) return;
      if (
        event.target instanceof Element &&
        event.target.closest("button, a, input, select, textarea, pre")
      )
        return;

      start = event.touches[0];
    },
    { passive: true },
  );

  surface.addEventListener("touchcancel", () => {
    start = undefined;
  });

  surface.addEventListener(
    "touchend",
    (event) => {
      const origin = start;
      start = undefined;
      if (
        !origin ||
        !mobile.matches ||
        event.touches.length ||
        !event.cancelable
      )
        return;

      const end = event.changedTouches[0];
      if (end?.identifier !== origin.identifier) return;
      const dx = end.clientX - origin.clientX;
      const dy = end.clientY - origin.clientY;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;

      event.preventDefault();
      navigate(dx < 0 ? 1 : -1);
    },
    { passive: false },
  );
}
