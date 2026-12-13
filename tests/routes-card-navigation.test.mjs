import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { dirname } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

const points = (
  await readdir(new URL("../src/content/routes/", import.meta.url), {
    withFileTypes: true,
  })
)
  .filter((entry) => entry.isDirectory())
  .map((entry) => ({ id: entry.name }))
  .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));

const componentPath = fileURLToPath(
  new URL("../src/components/routes-card.astro", import.meta.url),
);
const component = await readFile(componentPath, "utf8");
const script = component.match(/<script>([\s\S]*?)<\/script>/)[1];
const { outputFiles } = await build({
  stdin: {
    contents: script,
    loader: "ts",
    resolveDir: dirname(componentPath),
  },
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
});

const rect = (left, top, width, height) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

// Run the real component script with only browser layout APIs substituted.
function createMap({
  entries = points,
  markerGroups = entries.map((point) => [point.id]),
  offscreen = false,
  reverseMarkers = false,
} = {}) {
  const document = new EventTarget();
  document.activeElement = {};
  document.documentElement = { clientWidth: 1440 };

  class Element extends EventTarget {
    constructor(id) {
      super();
      this.id = id;
      this.attributes = new Map();
      this.dataset = {};
      this.style = {
        setProperty(name, value) {
          this[name] = value;
        },
        removeProperty(name) {
          delete this[name];
        },
      };
      this.replacements = 0;
      this.scrollTop = 0;
      this.disabled = false;
      this.animations = [];
    }
    setAttribute(name, value) {
      this.attributes.set(name, value);
    }
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }
    contains(target) {
      return this === target;
    }
    matches(selector) {
      return selector === ":focus-visible" && this.focusVisible;
    }
    replaceChildren(content) {
      this.contentId = content?.pointId;
      this.storyButtons = content?.storyButtons;
      this.replacements++;
    }
    hasChildNodes() {
      return this.contentId !== undefined;
    }
    focus(options) {
      assert.equal(options?.preventScroll, true);
      document.activeElement = this;
    }
    animate(keyframes, options) {
      const animation = {
        keyframes,
        options,
        cancelled: false,
        cancel() {
          this.cancelled = true;
        },
      };
      this.animations.push(animation);
      return animation;
    }
    click() {
      this.dispatchEvent(new Event("click"));
    }
  }

  const map = new Element("map");
  map.bounds = rect(100, offscreen ? 1200 : 100, 1160, 587);
  map.getBoundingClientRect = () => map.bounds;
  const markers = markerGroups.map((ids, index) => {
    const marker = new Element(ids[0]);
    marker.setAttribute("data-route-ids", ids.join(" "));
    marker.getBoundingClientRect = () =>
      marker.bounds ??
      rect(
        map.bounds.left + 50 + index * 75,
        map.bounds.top + 100 + (index % 3) * 50,
        28,
        28,
      );
    return marker;
  });
  const templates = entries.map((point) => {
    const stories = markerGroups.find((ids) => ids.includes(point.id));
    const cloneNode = () => {
      const storyButtons = new Map();
      if (stories.length > 1) {
        const index = stories.indexOf(point.id);
        for (const [direction, disabled] of [
          ["prev", index === 0],
          ["next", index === stories.length - 1],
        ]) {
          const button = new Element(direction);
          button.dataset = { routeStory: direction };
          button.disabled = disabled;
          button.closest = (selector) =>
            selector === "button[data-route-story]" ? button : null;
          storyButtons.set(direction, button);
        }
      }
      return { pointId: point.id, storyButtons };
    };
    return {
      dataset: { pointId: point.id, pointCity: stories[0] },
      content: { cloneNode },
    };
  });
  const previous = new Element("previous");
  const next = new Element("next");
  const card = new Element("routes-card");
  const tooltip = new Element("tooltip");
  const tooltipLabel = new Element("tooltip-label");
  tooltip.offsetWidth = 68;
  tooltip.offsetHeight = 32;
  tooltip.querySelector = (selector) =>
    selector === "[data-route-tooltip-label]" ? tooltipLabel : null;
  const closeButton = new Element("close");
  closeButton.closest = (selector) =>
    selector === "[data-route-close]" ? closeButton : null;
  const clickCard = (target) => {
    const event = new Event("click");
    Object.defineProperty(event, "target", { value: target });
    card.dispatchEvent(event);
  };
  card.querySelector = (selector) =>
    [...card.storyButtons.values()].find(
      (button) =>
        !button.disabled &&
        (selector === "button[data-route-story]:enabled" ||
          selector === `button[data-route-story="${button.id}"]:enabled`),
    );
  const routes = {
    querySelectorAll(selector) {
      assert.equal(selector, "template[data-point-id]");
      return templates;
    },
    querySelector(selector) {
      return { "[data-route-prev]": previous, "[data-route-next]": next }[
        selector
      ];
    },
  };
  card.closest = (selector) => (selector === ".routes__map" ? map : null);
  map.closest = (selector) => (selector === "#routes" ? routes : null);
  map.querySelector = (selector) =>
    selector === "[data-route-tooltip]" ? tooltip : null;
  map.querySelectorAll = (selector) => {
    assert.equal(selector, ".route-marker");
    return reverseMarkers ? [...markers].reverse() : markers;
  };
  document.querySelector = (selector) =>
    selector === "#routes-card" ? card : null;

  const window = new EventTarget();
  window.innerHeight = 900;
  window.scrollTo = () => assert.fail("Navigation must not scroll the page");
  const observers = [];
  class ResizeObserver {
    constructor(callback) {
      observers.push(callback);
    }
    observe() {}
  }
  runInNewContext(outputFiles[0].text, {
    document,
    window,
    Element,
    Node: Element,
    ResizeObserver,
    getComputedStyle(element) {
      return {
        width: `${Math.min(340, Number.parseFloat(element.style.maxWidth))}px`,
        height: `${Math.min(240, Number.parseFloat(element.style.maxHeight))}px`,
        getPropertyValue(name) {
          assert.equal(name, "--transition");
          return "0.2s";
        },
      };
    },
  });

  return {
    document,
    window,
    map,
    markers,
    previous,
    next,
    card,
    tooltip,
    tooltipLabel,
    close: () => clickCard(closeButton),
    clickStory(direction) {
      clickCard(card.storyButtons.get(direction));
    },
    resize: () => observers.forEach((callback) => callback()),
    selected: () =>
      markers
        .filter((marker) => marker.getAttribute("aria-pressed") === "true")
        .map((marker) => marker.id),
  };
}

const key = (target, type, value, repeat = false) => {
  const event = new Event(type, { cancelable: true });
  Object.defineProperties(event, {
    key: { value },
    repeat: { value: repeat },
  });
  target.dispatchEvent(event);
};

const pointer = (target, type, relatedTarget = null, pointerType = "mouse") => {
  const event = new Event(type);
  Object.defineProperties(event, {
    relatedTarget: { value: relatedTarget },
    pointerType: { value: pointerType },
  });
  target.dispatchEvent(event);
};

test("the tooltip follows the hovered marker opposite the card without changing the selection", () => {
  const fixture = createMap();
  const { card, markers, tooltip, tooltipLabel } = fixture;
  markers[0].bounds = rect(450, 300, 28, 28);
  markers[1].bounds = rect(850, 300, 28, 28);
  fixture.resize();

  pointer(markers[0], "pointerenter");
  assert.equal(card.dataset.pointerEdge, "left");
  assert.equal(tooltip.dataset.side, "left");
  assert.equal(tooltip.dataset.visible, "");
  assert.equal(tooltipLabel.textContent, points[0].id);

  pointer(markers[0], "pointerleave", markers[1]);
  pointer(markers[1], "pointerenter", markers[0]);
  assert.equal(tooltip.dataset.side, "right");
  assert.equal(tooltipLabel.textContent, points[1].id);
  assert.equal(card.contentId, points[0].id);
});

test("the tooltip stays open while hovered and Escape dismisses it without closing the card", () => {
  const fixture = createMap();
  const { card, document, markers, tooltip } = fixture;
  pointer(markers[0], "pointerenter");
  pointer(markers[0], "pointerleave", tooltip);
  pointer(tooltip, "pointerenter", markers[0]);
  assert.equal(tooltip.dataset.visible, "");

  key(document, "keydown", "Escape");
  assert.equal(tooltip.dataset.visible, undefined);
  assert.equal(tooltip.dataset.dismissed, "");
  assert.equal(card.contentId, points[0].id);

  pointer(markers[0], "pointerenter");
  pointer(markers[0], "pointerleave");
  assert.equal(tooltip.dataset.visible, undefined);
  assert.equal(tooltip.dataset.dismissed, undefined);
});

test("keyboard focus opens a tooltip without opening the card, and touch does not show it", () => {
  const { card, close, markers, tooltip, tooltipLabel } = createMap();
  close();
  pointer(markers[1], "pointerenter", null, "touch");
  assert.equal(tooltip.dataset.visible, undefined);

  markers[1].focusVisible = true;
  markers[1].dispatchEvent(new Event("focus"));
  assert.equal(tooltip.dataset.visible, "");
  assert.equal(tooltip.dataset.side, "left");
  assert.equal(tooltipLabel.textContent, points[1].id);
  assert.equal(card.contentId, undefined);

  markers[1].dispatchEvent(new Event("blur"));
  assert.equal(tooltip.dataset.visible, undefined);
});

test("the actual SVG assigns every story to exactly one city marker", async () => {
  const svg = await readFile(
    new URL("../src/assets/svg/map.svg", import.meta.url),
    "utf8",
  );
  const markerGroups = Array.from(
    svg.matchAll(
      /<g\b[^>]*class="route-marker"[^>]*data-route-ids="([^"]+)"[^>]*>/g,
    ),
    (match) => match[1].split(/\s+/),
  );
  assert.deepEqual(
    markerGroups.flat().sort(),
    points.map((point) => point.id).sort(),
  );
});

test("the first point is selected and animated without moving keyboard focus", () => {
  const fixture = createMap();
  assert.equal(fixture.card.contentId, points[0].id);
  assert.deepEqual(fixture.selected(), [points[0].id]);
  assert.notEqual(fixture.document.activeElement, fixture.card);
});

test("the pointer follows the marker on either horizontal edge and hides above or over it", () => {
  const fixture = createMap();
  const { card, map, markers } = fixture;
  assert.equal(card.dataset.pointerEdge, "left");
  assert.equal(card.style["--card-pointer-offset"], "98px");

  markers[0].bounds = rect(1180, 360, 28, 28);
  fixture.resize();
  assert.equal(card.dataset.pointerEdge, "right");
  assert.equal(card.style.top, "58px");
  assert.equal(card.style["--card-pointer-offset"], "216px");

  map.bounds = rect(100, 100, 420, 600);
  markers[0].bounds = rect(296, 500, 28, 28);
  fixture.resize();
  assert.equal(card.style.top, "144px");
  assert.equal(card.dataset.pointerEdge, undefined);

  map.bounds = rect(100, 100, 420, 300);
  markers[0].bounds = rect(296, 240, 28, 28);
  fixture.resize();
  assert.equal(card.dataset.pointerEdge, undefined);
});

test("the pointer hides when its marker leaves the visible map", () => {
  const fixture = createMap();
  const { card, document, markers } = fixture;
  document.documentElement.clientWidth = 750;
  markers[0].bounds = rect(749, 360, 28, 28);
  fixture.resize();
  assert.equal(card.dataset.pointerEdge, "right");

  markers[0].bounds = rect(750, 360, 28, 28);
  fixture.resize();
  assert.equal(card.style.left, "294px");
  assert.equal(card.dataset.pointerEdge, undefined);
});

test("next and previous wrap around both ends of the points list", () => {
  const { next, previous, card } = createMap();
  next.click();
  assert.equal(card.contentId, points[1].id);
  previous.click();
  assert.equal(card.contentId, points[0].id);
  previous.click();
  assert.equal(card.contentId, points.at(-1).id);
  next.click();
  assert.equal(card.contentId, points[0].id);
});

test("navigation follows data order even when SVG markers are in a different order", () => {
  const { next, card } = createMap({ reverseMarkers: true });
  next.click();
  assert.equal(card.contentId, points[1].id);
});

test("modal selection updates the map and subsequent navigation without moving focus", () => {
  const fixture = createMap();
  const focus = fixture.document.activeElement;
  fixture.document.dispatchEvent(
    new CustomEvent("route:select", { detail: points[4].id }),
  );
  assert.equal(fixture.card.contentId, points[4].id);
  assert.deepEqual(fixture.selected(), [points[4].id]);
  assert.equal(fixture.document.activeElement, focus);
  fixture.next.click();
  assert.equal(fixture.card.contentId, points[5].id);
});

test("story arrows stop at the city's boundaries and keep focus on an enabled arrow", () => {
  const entries = points.slice(0, 3);
  const fixture = createMap({
    entries,
    markerGroups: [[entries[0].id, entries[1].id], [entries[2].id]],
  });
  fixture.clickStory("prev");
  assert.equal(fixture.card.contentId, entries[0].id);
  fixture.document.activeElement = fixture.card.storyButtons.get("next");
  fixture.clickStory("next");
  assert.equal(fixture.card.contentId, entries[1].id);
  assert.deepEqual(fixture.selected(), [entries[0].id]);
  assert.equal(
    fixture.document.activeElement,
    fixture.card.storyButtons.get("prev"),
  );
  fixture.clickStory("next");
  assert.equal(fixture.card.contentId, entries[1].id);
  fixture.markers[0].click();
  assert.equal(fixture.card.contentId, entries[1].id);
  fixture.next.click();
  assert.equal(fixture.card.contentId, entries[2].id);
  assert.deepEqual(fixture.selected(), [entries[2].id]);
  assert.equal(fixture.card.storyButtons.size, 0);
  fixture.previous.click();
  assert.equal(fixture.card.contentId, entries[0].id);
  fixture.previous.click();
  assert.equal(fixture.card.contentId, entries[2].id);
});

test("map arrows land on the first story of the next city", () => {
  const entries = points.slice(0, 4);
  const fixture = createMap({
    entries,
    markerGroups: [
      entries.slice(0, 2).map(({ id }) => id),
      entries.slice(2).map(({ id }) => id),
    ],
  });
  fixture.next.click();
  assert.equal(fixture.card.contentId, entries[2].id);
  fixture.clickStory("next");
  assert.equal(fixture.card.contentId, entries[3].id);
  fixture.close();
  fixture.next.click();
  assert.equal(fixture.card.contentId, entries[0].id);
});

test("modal can select another story associated with the same city marker", () => {
  const entries = points.slice(0, 3);
  const fixture = createMap({
    entries,
    markerGroups: [[entries[0].id, entries[1].id], [entries[2].id]],
  });
  fixture.document.dispatchEvent(
    new CustomEvent("route:select", { detail: entries[1].id }),
  );
  assert.equal(fixture.card.contentId, entries[1].id);
  assert.deepEqual(fixture.selected(), [entries[0].id]);
  fixture.next.click();
  assert.equal(fixture.card.contentId, entries[2].id);
});

test("clicking a marker changes the current point for subsequent navigation", () => {
  const fixture = createMap();
  fixture.markers[6].click();
  assert.equal(fixture.card.contentId, points[6].id);
  fixture.next.click();
  assert.equal(fixture.card.contentId, points[7].id);
  fixture.previous.click();
  assert.equal(fixture.card.contentId, points[6].id);
  assert.deepEqual(fixture.selected(), [points[6].id]);
});

test("repeated marker clicks, outside clicks and Escape keep the current card content", () => {
  const fixture = createMap();
  const replacements = fixture.card.replacements;
  fixture.card.scrollTop = 40;
  fixture.markers[0].click();
  fixture.document.dispatchEvent(new Event("click"));
  key(fixture.document, "keydown", "Escape");
  assert.equal(fixture.card.replacements, replacements);
  assert.equal(fixture.card.scrollTop, 40);
});

test("closing hides the card, cancels its animation and focuses the city marker", () => {
  const fixture = createMap();
  const { card, document, markers } = fixture;
  const animation = card.animations.at(-1);
  fixture.close();
  assert.equal(card.contentId, undefined);
  assert.equal(card.dataset.pointerEdge, undefined);
  assert.deepEqual(fixture.selected(), []);
  assert.equal(animation.cancelled, true);
  assert.equal(document.activeElement, markers[0]);

  fixture.resize();
  key(markers[0], "keydown", "Enter");
  assert.equal(card.contentId, points[0].id);
  assert.deepEqual(fixture.selected(), [points[0].id]);
  assert.equal(document.activeElement, card);
  assert.equal(card.animations.length, 2);
});

test("arrows continue in either direction from the last closed route", () => {
  const fixture = createMap();
  fixture.next.click();
  fixture.close();
  fixture.next.click();
  assert.equal(fixture.card.contentId, points[2].id);
  fixture.close();
  fixture.previous.click();
  assert.equal(fixture.card.contentId, points[1].id);
});

test("reopening a city marker restores its last closed story", () => {
  const entries = points.slice(0, 3);
  const fixture = createMap({
    entries,
    markerGroups: [[entries[0].id, entries[1].id], [entries[2].id]],
  });
  fixture.clickStory("next");
  fixture.close();
  fixture.markers[0].click();
  assert.equal(fixture.card.contentId, entries[1].id);
  fixture.close();
  fixture.markers[1].click();
  assert.equal(fixture.card.contentId, entries[2].id);
});

test("the card remains mounted and keeps local coordinates while the page scrolls", () => {
  const fixture = createMap({ offscreen: true });
  assert.equal(fixture.card.contentId, points[0].id);
  assert.deepEqual(fixture.selected(), [points[0].id]);
  const { left, top, maxHeight } = fixture.card.style;
  const replacements = fixture.card.replacements;
  for (const mapTop of [700, 100, -16, -700, 1200]) {
    fixture.map.bounds = rect(100, mapTop, 1160, 587);
    fixture.window.dispatchEvent(new Event("scroll"));
    fixture.resize();
    assert.equal(fixture.card.style.left, left);
    assert.equal(fixture.card.style.top, top);
    assert.equal(fixture.card.style.maxHeight, maxHeight);
    assert.equal(fixture.card.style.visibility, undefined);
    assert.equal(fixture.card.replacements, replacements);
    assert.deepEqual(fixture.selected(), [points[0].id]);
  }
  fixture.next.click();
  assert.equal(fixture.card.contentId, points[1].id);
  assert.deepEqual(fixture.selected(), [points[1].id]);
});

test("navigation positions an offscreen marker's card inside the map", () => {
  const fixture = createMap();
  fixture.markers[1].bounds = rect(1800, 200, 28, 28);
  fixture.document.activeElement = fixture.next;
  fixture.next.click();
  assert.equal(fixture.card.contentId, points[1].id);
  assert.equal(fixture.card.dataset.pointerEdge, undefined);
  assert.equal(fixture.document.activeElement, fixture.next);
  const left = Number.parseFloat(fixture.card.style.left);
  const top = Number.parseFloat(fixture.card.style.top);
  assert.ok(left >= 16 && left + 340 <= 1144);
  assert.ok(top >= 16 && top + 240 <= 571);
});

test("Enter and Space select markers and focus the card without scrolling", () => {
  const fixture = createMap();
  key(fixture.markers[3], "keydown", "Enter");
  assert.equal(fixture.card.contentId, points[3].id);
  assert.equal(fixture.document.activeElement, fixture.card);
  key(fixture.markers[8], "keydown", " ");
  assert.equal(fixture.card.contentId, points[3].id);
  key(fixture.markers[8], "keyup", " ");
  assert.equal(fixture.card.contentId, points[8].id);
});

test("empty and single-city lists disable map navigation without errors", () => {
  for (const entries of [[], points.slice(0, 1)]) {
    const fixture = createMap({ entries });
    assert.equal(fixture.previous.disabled, true);
    assert.equal(fixture.next.disabled, true);
    fixture.next.click();
    fixture.previous.click();
    assert.equal(fixture.card.contentId, entries[0]?.id);
  }

  const entries = points.slice(0, 2);
  const fixture = createMap({
    entries,
    markerGroups: [entries.map(({ id }) => id)],
  });
  assert.equal(fixture.previous.disabled, true);
  assert.equal(fixture.next.disabled, true);
  fixture.clickStory("next");
  assert.equal(fixture.card.contentId, entries[1].id);
});

test("narrow screens can navigate to cards for markers outside the visible map", () => {
  const fixture = createMap();
  fixture.document.documentElement.clientWidth = 320;
  fixture.resize();
  fixture.previous.click();
  assert.equal(fixture.card.contentId, points.at(-1).id);
  const left = Number.parseFloat(fixture.card.style.left);
  const width = Number.parseFloat(fixture.card.style.maxWidth);
  assert.ok(left >= 16 && left + width <= 204);
});

test("changing a visible card animates it and cancels the previous change", () => {
  const fixture = createMap();
  fixture.next.click();
  const firstAnimation = fixture.card.animations.at(-1);
  assert.equal(firstAnimation.options.duration, 200);
  assert.equal(firstAnimation.keyframes[0].opacity, 0);
  assert.equal(firstAnimation.keyframes.at(-1).opacity, 1);
  fixture.markers[4].click();
  assert.equal(firstAnimation.cancelled, true);
  assert.equal(fixture.card.animations.length, 3);
  assert.equal(fixture.card.contentId, points[4].id);
  fixture.markers[4].click();
  assert.equal(fixture.card.animations.length, 3);
  fixture.map.bounds = rect(100, -700, 1160, 587);
  fixture.window.dispatchEvent(new Event("scroll"));
  assert.equal(fixture.card.animations.at(-1).cancelled, false);
});

test("rapid navigation keeps only the latest card animation active", () => {
  const fixture = createMap();
  for (let index = 0; index < 25; index++) fixture.next.click();
  assert.equal(fixture.card.contentId, points[25 % points.length].id);
  assert.equal(fixture.card.animations.length, 26);
  assert.equal(
    fixture.card.animations.filter((animation) => !animation.cancelled).length,
    1,
  );
});
