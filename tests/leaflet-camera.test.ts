// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapHandle, MapMarker, MapView } from "../src/types";

// Leaflet only animates a zoom where it finds 3D transforms, which jsdom does
// not claim to have. Real Leaflet, its real animation. Frames go through a gate
// that a test can close, as a browser does for a tab nobody is looking at.
const tab = vi.hoisted(() => {
  (window as unknown as { WebKitCSSMatrix: unknown }).WebKitCSSMatrix = class {
    m11 = 1;
  };
  const real = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  const waiting = new Map<number, FrameRequestCallback>();
  let shut = false;
  let next = -1;
  window.requestAnimationFrame = globalThis.requestAnimationFrame = (run) => {
    if (!shut) return real((t) => (shut ? void waiting.set(next--, run) : run(t)));
    waiting.set(next, run);
    return next--;
  };
  window.cancelAnimationFrame = globalThis.cancelAnimationFrame = (id) => {
    if (!waiting.delete(id)) cancel(id);
  };
  let state = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  const turn = (to: string) => {
    state = to;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  return {
    /** No frame runs from here on. */
    stop: () => void (shut = true),
    hide: () => {
      shut = true;
      turn("hidden");
    },
    /** The frames that waited run first, all in one go, as a browser runs them. */
    show: () => {
      shut = false;
      turn("visible");
      const due = [...waiting.values()];
      waiting.clear();
      for (const run of due) run(performance.now());
    },
  };
});

import { leafletProvider } from "../src/leaflet";

const START: MapView = { center: { lat: 0, lng: 0 }, zoom: 4 };
const ZOOMED: MapView = { center: { lat: 0, lng: 0 }, zoom: 5 };

let host: HTMLElement;
let handle: MapHandle;

const mount = (markers: MapMarker[] = []) => leafletProvider().mount(host, { view: START, markers });
const gliding = () => host.querySelector(".leaflet-zoom-anim") !== null;
const frame = () => new Promise(requestAnimationFrame);
/** The camera once nothing moves it any more: the zoom has ended and several frames agree. */
async function rest(): Promise<MapView> {
  await vi.waitFor(async () => {
    const before = JSON.stringify(handle.getView());
    for (let i = 0; i < 5; i++) await frame();
    if (gliding() || JSON.stringify(handle.getView()) !== before) throw new Error("still moving");
  }, 4000);
  return handle.getView();
}

beforeEach(async () => {
  host = document.createElement("div");
  // jsdom lays nothing out; Leaflet reads its size from these.
  Object.defineProperties(host, { clientWidth: { value: 800 }, clientHeight: { value: 480 } });
  document.body.append(host);
  handle = await mount([{ id: "van", position: { lat: 0, lng: 0 } }]);
  await rest();
});

afterEach(() => {
  tab.show();
  handle.destroy();
  document.body.innerHTML = "";
});

describe("a camera asked for while the map is still zooming", () => {
  beforeEach(async () => {
    handle.setView(ZOOMED, true);
    await vi.waitFor(() => expect(gliding()).toBe(true));
  });

  it("is where the map ends up, and the only one reported", async () => {
    const seen: MapView[] = [];
    handle.on("viewchange", (v) => seen.push(v));
    handle.setView({ center: { lat: 0, lng: 22.5 }, zoom: 4 }, true);
    expect(await rest()).toEqual({ center: { lat: 0, lng: 22.5 }, zoom: 4 });
    expect(new Set(seen.map((v) => v.center.lng))).toEqual(new Set([22.5]));
  });

  it("can be a centre alone, which keeps the zoom it was going to", async () => {
    handle.setView({ center: { lat: 0, lng: 5.625 } }, true);
    const view = await rest();
    expect(view.center.lng).toBeCloseTo(5.625, 1);
    expect(view.zoom).toBe(5);
  });

  it("can be a fit", async () => {
    handle.fitBounds([{ lat: 0, lng: 0 }, { lat: 0, lng: 45 }]);
    const view = await rest();
    expect(view.center.lng).toBeCloseTo(22.5, 1);
    expect(view.zoom).toBe(4);
  });

  it("is the last of several", async () => {
    handle.setView({ center: { lat: 0, lng: 45 }, zoom: 3 }, true);
    handle.setView({ center: { lat: 0, lng: 22.5 } }, true);
    const view = await rest();
    expect(view.center.lng).toBeCloseTo(22.5, 1);
    expect(view.zoom).toBe(3);
  });

  it("is forgotten when the map is taken down first", async () => {
    handle.setView({ center: { lat: 0, lng: 22.5 }, zoom: 4 }, true);
    handle.destroy();
    for (let i = 0; i < 5; i++) await frame();
    handle = await mount(); // the element is free again
    expect(handle.getView()).toEqual(START);
  });
});

it("can be taken down while it is zooming, without an error when the zoom would have ended", async () => {
  const timers = vi.spyOn(globalThis, "setTimeout");
  handle.setView(ZOOMED, true);
  await vi.waitFor(() => expect(gliding()).toBe(true));
  const pending = timers.mock.calls.filter(([, delay]) => delay === 250).map(([fn]) => fn as () => void);
  timers.mockRestore();
  handle.destroy();
  expect(pending.length).toBeGreaterThan(0);
  for (const end of pending) expect(end).not.toThrow();
  handle = await mount();
});

it("a second camera in the same frame wins over the first", async () => {
  handle.setView(ZOOMED, true);
  handle.setView({ center: { lat: 0, lng: 22.5 }, zoom: 4 }, true);
  expect(await rest()).toEqual({ center: { lat: 0, lng: 22.5 }, zoom: 4 });
});

const at = (lng: number, zoom = 4): MapView => ({ center: { lat: 0, lng }, zoom });

describe("a camera that needs no frame is there at once", () => {
  beforeEach(() => tab.stop());

  it("after two changes in a row without animation", () => {
    handle.setView(at(11.25, 5), false);
    handle.setView(at(22.5), false);
    expect(handle.getView()).toEqual(at(22.5));
  });

  it("after a move that keeps the zoom, animated or not", () => {
    handle.setView({ center: { lat: 0, lng: 11.25 } }, true);
    handle.setView(at(22.5), false);
    expect(handle.getView()).toEqual(at(22.5));
    handle.setView({ center: { lat: 0, lng: 11.25 } }, false);
    expect(handle.getView()).toEqual(at(11.25));
  });

  it("after asking for a zoom the map does not have", () => {
    handle.setView(at(0, 19), false);
    handle.setView(at(0, 25), true); // 19 is the deepest: nothing to animate
    handle.setView(at(22.5), false);
    expect(handle.getView()).toEqual(at(22.5));
  });

  it("after a fit that keeps the zoom", () => {
    handle.fitBounds([{ lat: 0, lng: -22.5 }, { lat: 0, lng: 22.5 }]);
    handle.setView(at(22.5), false);
    expect(handle.getView()).toEqual(at(22.5));
  });
});

describe("a tab nobody is looking at, where no frame ever runs", () => {
  const seen: MapView[] = [];
  beforeEach(() => {
    seen.length = 0;
    handle.on("viewchange", (v) => seen.push(v));
  });

  it("makes and reports every camera at once", () => {
    tab.hide();
    handle.setView(at(0, 5), true);
    expect(handle.getView()).toEqual(at(0, 5));
    handle.setView(at(22.5), true);
    expect(handle.getView()).toEqual(at(22.5));
    handle.setView({ center: { lat: 0, lng: 11.25 } }, true);
    expect(handle.getView()).toEqual(at(11.25));
    handle.fitBounds([{ lat: 0, lng: -45 }, { lat: 0, lng: 45 }]);
    expect(handle.getView()).toEqual(at(0, 3));
    // Leaflet ends a zoom with two events, so one camera can be reported twice.
    const cameras = seen.map((v) => JSON.stringify(v));
    expect(cameras.filter((v, i) => v !== cameras[i - 1])).toEqual([at(0, 5), at(22.5), at(11.25), at(0, 3)].map((v) => JSON.stringify(v)));
  });

  it("applies the change that was held when it was hidden, and is still there when shown", async () => {
    tab.stop();
    handle.setView(ZOOMED, true); // its frame has not run yet
    handle.setView({ center: { lat: 0, lng: 22.5 } }, true); // so this one is held
    tab.hide();
    expect(handle.getView()).toEqual(at(22.5, 5));
    expect(seen).toEqual([at(22.5, 5)]);

    tab.show(); // Leaflet's old frame runs now, and must not take the map back
    expect(handle.getView()).toEqual(at(22.5, 5));
    expect(gliding()).toBe(false);
    expect(await rest()).toEqual(at(22.5, 5));
    expect(new Set(seen.map((v) => v.center.lng))).toEqual(new Set([22.5]));
  });

  it("keeps a camera set while hidden over the zoom that was waiting", async () => {
    tab.stop();
    handle.setView(ZOOMED, true);
    tab.hide();
    expect(handle.getView()).toEqual(ZOOMED);
    handle.setView(at(11.25, 3), true);
    expect(handle.getView()).toEqual(at(11.25, 3));
    tab.show();
    expect(await rest()).toEqual(at(11.25, 3));
  });

  it("finishes a move that was under way when it was hidden", () => {
    handle.setView({ center: { lat: 0, lng: 11.25 } }, true);
    tab.hide();
    expect(handle.getView().center.lng).toBeCloseTo(11.25, 1);
    expect(seen.at(-1)!.center.lng).toBeCloseTo(11.25, 1);
  });

  it("applies the held change when the zoom that is running ends", async () => {
    handle.setView(ZOOMED, true);
    await vi.waitFor(() => expect(gliding()).toBe(true));
    handle.setView(at(22.5), true);
    tab.hide();
    await vi.waitFor(() => expect(handle.getView()).toEqual(at(22.5)));
  });

  it("is no longer listened for once the map is taken down", async () => {
    const added = vi.spyOn(document, "addEventListener");
    const removed = vi.spyOn(document, "removeEventListener");
    const only = (spy: typeof added | typeof removed) => spy.mock.calls.filter(([type]) => type === "visibilitychange").map(([, run]) => run);
    handle.destroy();
    handle = await mount();
    const [listener] = only(added);
    expect(listener).toBeTypeOf("function");
    handle.setView(ZOOMED, true);
    handle.destroy();
    expect(only(removed)).toContain(listener);
    expect(() => tab.hide()).not.toThrow();
    added.mockRestore();
    removed.mockRestore();
    tab.show();
    handle = await mount();
  });
});

describe("a marker whose label changes", () => {
  const pin = () => host.querySelector<HTMLElement>("[data-map-marker-id=van]")!;
  const title = () => pin().closest("[title]")?.getAttribute("title") ?? null;
  const hover = () => {
    pin().parentElement!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    return host.querySelector(".leaflet-tooltip")?.innerHTML ?? null;
  };
  const relabel = (label?: string) => handle.setMarkers([{ id: "van", position: { lat: 0, lng: 0 }, label }]);

  it("shows the new one, on the pin and on hover, and can gain and lose it", async () => {
    expect([title(), hover()]).toEqual([null, null]);
    relabel("Van 1");
    expect([title(), hover()]).toEqual(["Van 1", "Van 1"]);
    relabel("<b>Van 2</b>");
    expect([title(), hover()]).toEqual(["<b>Van 2</b>", "&lt;b&gt;Van 2&lt;/b&gt;"]);
    relabel();
    // Leaflet fades the old one out first.
    await vi.waitFor(() => expect([title(), hover()]).toEqual([null, null]));
  });
});
