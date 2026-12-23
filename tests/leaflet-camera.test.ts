// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapHandle, MapMarker, MapView } from "../src/types";

// Leaflet only animates a zoom where it finds 3D transforms, which jsdom does
// not claim to have. Real Leaflet, its real animation, no mocks beyond this.
vi.hoisted(() => {
  (window as unknown as { WebKitCSSMatrix: unknown }).WebKitCSSMatrix = class {
    m11 = 1;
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
