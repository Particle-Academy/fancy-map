// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapMarker, MapMountOptions } from "../src/types";

const googleMarkers: { icon: { fillColor: string; strokeColor: string }; label?: { color: string }; title?: string | null }[] = [];

vi.mock("@googlemaps/js-api-loader", () => ({ setOptions: () => {}, importLibrary: async () => ({}) }));

import { googleProvider } from "../src/google";
import { leafletProvider } from "../src/leaflet";

const pin = (id: string, extra: Partial<MapMarker> = {}): MapMarker => ({
  id,
  position: { lat: 1, lng: 2 },
  icon: "A",
  ...extra,
});

const options = (markers: MapMarker[], selectedId: string | null = null) =>
  ({ view: { center: { lat: 1, lng: 2 }, zoom: 4 }, markers, selectedId }) as MapMountOptions;

let host: HTMLElement;

beforeEach(() => {
  googleMarkers.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  class Marker {
    constructor(private o: (typeof googleMarkers)[number]) {
      googleMarkers.push(o);
    }
    setPosition() {}
    setTitle(title: string | null) {
      this.o.title = title;
    }
    addListener() {}
    setMap() {}
  }
  class GoogleMap {
    addListener() {}
    getCenter() {}
    getZoom() {}
  }
  class Point {}
  vi.stubGlobal("google", { maps: { Map: GoogleMap, Marker, Point } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("google pins", () => {
  const mount = (markers: MapMarker[], selected?: string) =>
    googleProvider({ apiKey: "test" }).mount(host, options(markers, selected ?? null));

  it("look as they always did when no token is set", async () => {
    await mount([pin("a"), pin("b")], "b");
    expect(googleMarkers[0]).toMatchObject({ icon: { fillColor: "#2563eb", strokeColor: "#ffffff" }, label: { color: "#ffffff" } });
    expect(googleMarkers[1]!.icon.strokeColor).toBe("#1d4ed8");
  });

  it("take the theme's colours from the map element", async () => {
    host.style.setProperty("--fancy-p-info-600", "#111111");
    host.style.setProperty("--fancy-map-pin-on", "#222222");
    host.style.setProperty("--fancy-focus", "#333333");
    await mount([pin("a"), pin("b")], "b");
    expect(googleMarkers[0]).toMatchObject({ icon: { fillColor: "#111111", strokeColor: "#222222" }, label: { color: "#222222" } });
    expect(googleMarkers[1]!.icon.strokeColor).toBe("#333333");
  });

  it("prefer the pin token over the palette, and a marker's own colour over both", async () => {
    host.style.setProperty("--fancy-p-info-600", "#111111");
    host.style.setProperty("--fancy-map-pin", "#444444");
    await mount([pin("a"), pin("b", { color: "#555555" })]);
    expect(googleMarkers.map((m) => m.icon.fillColor)).toEqual(["#444444", "#555555"]);
  });

  it("skip a token the browser cannot read", async () => {
    host.style.setProperty("--fancy-map-pin", "not-a-colour");
    await mount([pin("a")]);
    expect(googleMarkers[0]!.icon.fillColor).toBe("#2563eb");
  });
});

describe("google markers", () => {
  it("take a changed label as their title", async () => {
    const handle = await googleProvider({ apiKey: "test" }).mount(host, options([pin("a", { label: "Old" })]));
    expect(googleMarkers[0]!.title).toBe("Old");
    handle.setMarkers([pin("a", { label: "New" })]);
    expect(googleMarkers[0]!.title).toBe("New");
    handle.setMarkers([pin("a")]);
    expect(googleMarkers[0]!.title).toBeNull();
  });

  it("draw nothing for a map that was given up while Google was loading", async () => {
    const gone = new AbortController();
    const mounting = googleProvider({ apiKey: "test" }).mount(host, { ...options([pin("a")]), signal: gone.signal });
    gone.abort();
    await expect(mounting).rejects.toThrow();
    expect(googleMarkers).toEqual([]);
  });
});

describe("leaflet pins", () => {
  const pinEl = (id: string) => host.querySelector<HTMLElement>(`[data-map-marker-id="${id}"]`)!;

  it("leave the colour to the page unless the marker names one", async () => {
    const handle = await leafletProvider().mount(host, options([pin("a"), pin("b", { color: "#555555" })]));
    expect(pinEl("a").style.getPropertyValue("--fancy-map-pin")).toBe("");
    expect(pinEl("b").style.getPropertyValue("--fancy-map-pin")).toBe("#555555");
    handle.destroy();
  });

  it("fall back through the kit's tokens to the original colours", async () => {
    const handle = await leafletProvider().mount(host, options([pin("a")]));
    const css = document.getElementById("fancy-map-leaflet-pin-style")?.textContent ?? "";
    expect(css).toContain("background:var(--fancy-map-pin,var(--fancy-p-info-600,#2563eb))");
    expect(css).toContain("var(--fancy-map-pin-selected,var(--fancy-focus,#2563eb))");
    handle.destroy();
  });
});
