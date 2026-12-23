import type {
  LatLng,
  MapEventMap,
  MapHandle,
  MapMarker,
  MapMountOptions,
  MapProvider,
  MapView,
} from "./types";

/**
 * fancy-map Leaflet provider — OpenStreetMap by default, or any XYZ raster tile
 * source (Stadia, CARTO, Mapbox raster, your own tile server).
 *
 * `leaflet` is an OPTIONAL peer dependency: install it in apps that use this
 * provider, and import its stylesheet once (`import "leaflet/dist/leaflet.css"`).
 * Leaflet is loaded dynamically inside `mount` (which runs client-side), so this
 * module is safe to import in an SSR bundle.
 */

export type LeafletProviderOptions = {
  /** XYZ tile URL template. Defaults to OpenStreetMap. */
  tileUrl?: string;
  /** Attribution HTML for the tile source. */
  attribution?: string;
  /** Extra options forwarded to `L.tileLayer` (maxZoom, subdomains, …). */
  tileLayerOptions?: Record<string, unknown>;
  /** Extra options forwarded to `L.map` (zoomControl, scrollWheelZoom, …). */
  mapOptions?: Record<string, unknown>;
};

const OSM_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const PIN_STYLE_ID = "fancy-map-leaflet-pin-style";
const PIN_CSS = `
.fancy-map-pin{display:flex;align-items:center;justify-content:center;width:26px;height:26px;
  border-radius:50% 50% 50% 0;background:var(--fancy-map-pin,var(--fancy-p-info-600,#2563eb));transform:rotate(-45deg);
  box-shadow:0 1px 4px rgba(0,0,0,.4);border:2px solid var(--fancy-map-pin-on,#fff);cursor:pointer;transition:transform .12s}
.fancy-map-pin>span{transform:rotate(45deg);font-size:12px;line-height:1;color:var(--fancy-map-pin-on,#fff);font-weight:700}
.fancy-map-pin.is-selected{outline:3px solid color-mix(in srgb,var(--fancy-map-pin-selected,var(--fancy-focus,#2563eb)) 50%,transparent);outline-offset:1px}
.fancy-map-pin:hover{transform:rotate(-45deg) scale(1.08)}`;

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );
}

function ensurePinStyle(): void {
  if (typeof document === "undefined" || document.getElementById(PIN_STYLE_ID)) {
    return;
  }
  const el = document.createElement("style");
  el.id = PIN_STYLE_ID;
  el.textContent = PIN_CSS;
  document.head.appendChild(el);
}

/**
 * Is Leaflet's own stylesheet missing?
 *
 * Leaflet ships `leaflet/dist/leaflet.css` and the consumer imports it; this
 * package cannot import it for them without assuming their bundler handles CSS.
 * What it CAN do is notice, because the failure is otherwise silent and reads as
 * a different bug entirely: tiles are still fetched and painted, so a map-shaped
 * thing appears, but `.leaflet-tile { position: absolute }` never applied and
 * every tile lays out in normal flow, stacking 256px apart. The tile transforms
 * are all correct, which is what makes it look like broken geometry rather than
 * broken CSS.
 *
 * Probes `.leaflet-pane`, which leaflet.css positions absolutely, using a
 * detached-but-rendered element so nothing is visible and nothing is left
 * behind.
 */
let warnedAboutStylesheet = false;

/** Say it once per page, not once per map. */
function warnIfStylesheetMissing(): void {
  if (warnedAboutStylesheet || !leafletStylesheetMissing()) return;
  warnedAboutStylesheet = true;
  console.error(
    "[fancy-map] Leaflet's stylesheet is not loaded, so tiles will stack instead " +
      "of tiling. Add `import \"leaflet/dist/leaflet.css\";` once, anywhere in your app.",
  );
}

export function leafletStylesheetMissing(): boolean {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") {
    return false;
  }
  const probe = document.createElement("div");
  probe.className = "leaflet-pane";
  // Must be in the document to have a computed style, and must not affect it.
  probe.style.display = "none";
  document.body.appendChild(probe);
  try {
    return getComputedStyle(probe).position !== "absolute";
  } finally {
    probe.remove();
  }
}

export function leafletProvider(options: LeafletProviderOptions = {}): MapProvider {
  return {
    name: "leaflet",
    async mount(host: HTMLElement, mount: MapMountOptions): Promise<MapHandle> {
      const mod = await import("leaflet");
      const L = ((mod as unknown as { default?: typeof import("leaflet") }).default ??
        mod) as typeof import("leaflet");
      mount.signal?.throwIfAborted();
      ensurePinStyle();
      warnIfStylesheetMissing();

      const map = L.map(host, { zoomControl: true, ...(options.mapOptions ?? {}) }).setView(
        [mount.view.center.lat, mount.view.center.lng],
        mount.view.zoom,
      );

      L.tileLayer(options.tileUrl ?? OSM_URL, {
        attribution: options.attribution ?? OSM_ATTRIBUTION,
        maxZoom: 19,
        ...(options.tileLayerOptions ?? {}),
      }).addTo(map);

      // Leaflet measures the container at init; when the host is sized by
      // flexbox/grid (or hydrates after SSR) that first measurement can be
      // stale, laying tiles out at the wrong size. Recompute once the layout
      // settles (double rAF). Ongoing window resizes are handled by Leaflet's
      // own `trackResize` — no ResizeObserver (calling invalidateSize from one
      // feeds back into a growth loop).
      let raf1: number | undefined;
      let raf2: number | undefined;
      if (typeof requestAnimationFrame === "function") {
        raf1 = requestAnimationFrame(() => {
          raf2 = requestAnimationFrame(() => map.invalidateSize());
        });
      }

      const listeners = new Map<keyof MapEventMap, Set<(p: never) => void>>();
      const emit = <K extends keyof MapEventMap>(event: K, payload: MapEventMap[K]) => {
        listeners.get(event)?.forEach((cb) => (cb as (p: MapEventMap[K]) => void)(payload));
      };

      const markerLayers = new Map<string, import("leaflet").Marker>();
      const markerData = new Map<string, MapMarker>();
      let selected: string | null = mount.selectedId ?? null;

      const iconFor = (m: MapMarker) =>
        L.divIcon({
          className: "",
          html: `<div class="fancy-map-pin${m.id === selected ? " is-selected" : ""}" data-map-marker-id="${esc(m.id)}"${m.color ? ` style="--fancy-map-pin:${esc(m.color)}"` : ""}><span>${esc(m.icon ?? "")}</span></div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 26],
        });

      /** Leaflet reads a marker's title and tooltip once, when it is added. */
      const relabel = (marker: import("leaflet").Marker, label?: string) => {
        marker.options.title = label;
        const el = marker.getElement();
        if (label) {
          el?.setAttribute("title", label);
          if (marker.getTooltip()) {
            marker.setTooltipContent(esc(label));
          } else {
            marker.bindTooltip(esc(label));
          }
        } else {
          el?.removeAttribute("title");
          marker.unbindTooltip();
        }
      };

      const addMarker = (m: MapMarker) => {
        const marker = L.marker([m.position.lat, m.position.lng], {
          icon: iconFor(m),
          draggable: !!m.draggable,
          title: m.label,
        }).addTo(map);
        marker.on("click", () => emit("markerclick", { id: m.id, marker: markerData.get(m.id) ?? m }));
        marker.on("dragend", () => {
          const ll = marker.getLatLng();
          emit("markerdragend", { id: m.id, position: { lat: ll.lat, lng: ll.lng } });
        });
        if (m.label) {
          marker.bindTooltip(esc(m.label));
        }
        markerLayers.set(m.id, marker);
        markerData.set(m.id, m);
      };

      for (const m of mount.markers) {
        addMarker(m);
      }

      const currentView = (): MapView => {
        const c = map.getCenter();
        return { center: { lat: c.lat, lng: c.lng }, zoom: map.getZoom() };
      };

      // Leaflet drops a camera change that arrives during a zoom animation, and a
      // zoom starts one frame after it is asked for. So a change that arrives in
      // either is held, and made once the map is still; the newest one wins.
      type Change = { view: Partial<MapView>; animate: boolean } | { points: LatLng[]; padding: number };
      let held: Change | null = null;
      let zooming = false;
      let starting: number | undefined;

      const make = (change: Change) => {
        if ("points" in change) {
          const bounds = L.latLngBounds(change.points.map((p) => [p.lat, p.lng] as [number, number]));
          map.fitBounds(bounds, { padding: [change.padding, change.padding] });
        } else {
          const c = change.view.center ?? currentView().center;
          const z = change.view.zoom ?? map.getZoom();
          map.setView([c.lat, c.lng], z, { animate: change.animate });
        }
        // Asked for after Leaflet's own frame, so by then a zoom has begun.
        if (typeof requestAnimationFrame === "function") {
          starting = requestAnimationFrame(() => {
            starting = undefined;
            release();
          });
        }
      };
      const release = () => {
        if (held && !zooming && starting === undefined) {
          const change = held;
          held = null;
          make(change);
        }
      };
      const move = (change: Change) => {
        if (!zooming && starting === undefined) {
          make(change);
        } else if (held && "view" in held && "view" in change) {
          held = { ...change, view: { ...held.view, ...change.view } };
        } else {
          held = change;
        }
      };

      map.on("zoomstart", () => {
        zooming = true;
      });
      map.on("moveend zoomend", (e) => {
        if (e.type === "moveend") {
          zooming = false; // Leaflet ends a zoom with zoomend, then moveend
        }
        if (!held) {
          emit("viewchange", currentView());
        } else {
          release();
        }
      });
      map.on("click", (e: import("leaflet").LeafletMouseEvent) =>
        emit("click", { position: { lat: e.latlng.lat, lng: e.latlng.lng } }),
      );

      return {
        setView(view, animate = true) {
          move({ view, animate });
        },
        getView: currentView,
        setMarkers(next: MapMarker[]) {
          const seen = new Set<string>();
          for (const m of next) {
            seen.add(m.id);
            const existing = markerLayers.get(m.id);
            if (existing) {
              const prev = markerData.get(m.id);
              existing.setLatLng([m.position.lat, m.position.lng]);
              markerData.set(m.id, m);
              // Re-render the icon only when its visual inputs changed.
              if (
                !prev ||
                prev.color !== m.color ||
                prev.icon !== m.icon ||
                prev.label !== m.label
              ) {
                existing.setIcon(iconFor(m));
              }
              if (prev?.label !== m.label) {
                relabel(existing, m.label);
              }
              if (!!m.draggable !== !!prev?.draggable) {
                if (m.draggable) {
                  existing.dragging?.enable();
                } else {
                  existing.dragging?.disable();
                }
              }
            } else {
              addMarker(m);
            }
          }
          for (const [id, marker] of markerLayers) {
            if (!seen.has(id)) {
              marker.remove();
              markerLayers.delete(id);
              markerData.delete(id);
            }
          }
        },
        setSelected(id) {
          selected = id;
          for (const [mid, marker] of markerLayers) {
            const el = marker.getElement()?.querySelector<HTMLElement>(".fancy-map-pin");
            if (el) {
              el.classList.toggle("is-selected", mid === id);
            }
          }
        },
        fitBounds(points: LatLng[], padding = 40) {
          if (!points.length) {
            return;
          }
          move({ points, padding });
        },
        on(event, cb) {
          let set = listeners.get(event);
          if (!set) {
            set = new Set();
            listeners.set(event, set);
          }
          set.add(cb as (p: never) => void);
          return () => {
            set.delete(cb as (p: never) => void);
          };
        },
        destroy() {
          if (typeof cancelAnimationFrame === "function") {
            if (raf1 !== undefined) {
              cancelAnimationFrame(raf1);
            }
            if (raf2 !== undefined) {
              cancelAnimationFrame(raf2);
            }
            if (starting !== undefined) {
              cancelAnimationFrame(starting);
            }
          }
          held = null;
          // Leaflet does not cancel the end of a running zoom when the map is
          // removed, and it then throws on the map that is gone.
          (map as unknown as { _animatingZoom?: boolean })._animatingZoom = false;
          map.remove();
          markerLayers.clear();
          markerData.clear();
        },
      };
    },
  };
}
