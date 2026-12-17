import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import { StyleSheet, View } from "react-native";
import L, { type LayerGroup, type Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";
import "../web.css";
import type {
  MapCanvasHandle,
  MapCanvasProps,
  MapPoint,
  MapRegion,
} from "./MapCanvas.types";

const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  props,
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const circlesRef = useRef<LayerGroup | null>(null);
  const linesRef = useRef<LayerGroup | null>(null);
  const markersRef = useRef<LayerGroup | null>(null);
  const liveMarkerRef = useRef<L.Marker | null>(null);
  const liveHeadingElRef = useRef<HTMLDivElement | null>(null);
  const liveColorRef = useRef<string | null>(null);
  const bubblesRef = useRef<LayerGroup | null>(null);
  const callbacksRef = useRef(props);
  const initialRegionRef = useRef(props.initialRegion);
  callbacksRef.current = props;

  useImperativeHandle(ref, () => ({
    animateToRegion: (region, duration) => {
      mapRef.current?.setView(
        [region.latitude, region.longitude],
        zoomForDelta(region.latitudeDelta),
        { animate: true, duration: (duration ?? 300) / 1000 },
      );
    },
    fitToCoordinates: (coordinates, options) => {
      if (!mapRef.current || coordinates.length === 0) return;
      const bounds = L.latLngBounds(coordinates.map(toLatLng));
      mapRef.current.fitBounds(bounds, {
        paddingTopLeft: [options.edgePadding.left, options.edgePadding.top],
        paddingBottomRight: [options.edgePadding.right, options.edgePadding.bottom],
        animate: options.animated,
      });
    },
    setCamera: (camera) => {
      mapRef.current?.setView(
        [camera.center.latitude, camera.center.longitude],
        camera.zoom ?? 16,
        { animate: false },
      );
    },
    animateCamera: (camera, options) => {
      const map = mapRef.current;
      if (!map) return;
      const targetZoom = camera.zoom ?? map.getZoom();
      if (options?.duration === 0) {
        map.setView([camera.center.latitude, camera.center.longitude], targetZoom, {
          animate: false,
        });
        return;
      }
      const durationSec = (options?.duration ?? 500) / 1000;
      if (Math.abs(map.getZoom() - targetZoom) > 0.15) {
        map.setView([camera.center.latitude, camera.center.longitude], targetZoom, {
          animate: true,
          duration: durationSec,
        });
      } else {
        map.panTo([camera.center.latitude, camera.center.longitude], {
          animate: true,
          duration: durationSec,
          easeLinearity: 0.5,
          noMoveStart: true,
        });
      }
    },
    updateLivePosition: (position) => {
      if (!position || !liveMarkerRef.current) return;
      liveMarkerRef.current.setLatLng([position.latitude, position.longitude]);
      if (liveHeadingElRef.current && position.heading !== undefined) {
        liveHeadingElRef.current.style.transform = carTransform(position.heading);
      }
    },
  }));

  useEffect(() => {
    if (!containerRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: true,
      attributionControl: true,
    }).setView(
      [initialRegionRef.current.latitude, initialRegionRef.current.longitude],
      zoomForDelta(initialRegionRef.current.latitudeDelta),
    );
    mapRef.current = map;
    circlesRef.current = L.layerGroup().addTo(map);
    linesRef.current = L.layerGroup().addTo(map);
    markersRef.current = L.layerGroup().addTo(map);
    bubblesRef.current = L.layerGroup().addTo(map);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    map.getPane("tilePane")?.classList.toggle("map-tiles-dark", callbacksRef.current.isDark);

    const onClick = (event: L.LeafletMouseEvent) => {
      callbacksRef.current.onPress(fromLatLng(event.latlng));
    };
    const onLongPress = (event: L.LeafletMouseEvent) => {
      event.originalEvent.preventDefault();
      callbacksRef.current.onLongPress(fromLatLng(event.latlng));
    };
    const onMoveEnd = () => {
      callbacksRef.current.onRegionChangeComplete(getRegion(map));
    };
    const onDragStart = () => callbacksRef.current.onPanDrag();
    map.on("click", onClick);
    map.on("contextmenu", onLongPress);
    map.on("moveend", onMoveEnd);
    map.on("dragstart", onDragStart);
    const resizeObserver = new ResizeObserver(() => map.invalidateSize());
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      liveMarkerRef.current?.remove();
      liveMarkerRef.current = null;
      liveHeadingElRef.current = null;
      liveColorRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.invalidateSize();
    map.getPane("tilePane")?.classList.toggle("map-tiles-dark", props.isDark);
  }, [props.isDark]);

  useEffect(() => {
    const layer = circlesRef.current;
    if (!layer) return;
    layer.clearLayers();
    props.circles.forEach((circle) => {
      L.circle(toLatLng(circle.center), {
        radius: circle.radius,
        color: circle.strokeColor,
        fillColor: circle.fillColor,
        fillOpacity: 1,
        weight: circle.strokeWidth,
        interactive: false,
      }).addTo(layer);
    });
  }, [props.circles]);

  useEffect(() => {
    const layer = linesRef.current;
    if (!layer) return;
    layer.clearLayers();
    props.lines.forEach((line) => {
      const polyline = L.polyline(line.coordinates.map(toLatLng), {
        color: line.color,
        weight: line.width,
        opacity: line.opacity ?? 1,
        dashArray: line.dashPattern?.join(" "),
        lineCap: "round",
      }).addTo(layer);
      if (line.onPress) polyline.on("click", line.onPress);
    });
  }, [props.lines]);

  useEffect(() => {
    containerRef.current?.classList.toggle("reduce-motion", Boolean(props.reduceMotion));
  }, [props.reduceMotion]);

  useEffect(() => {
    const layer = markersRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;

    const nonLiveMarkers = props.markers.filter((m) => m.kind !== "live");
    layer.clearLayers();
    nonLiveMarkers.forEach((marker) => {
      L.marker(toLatLng(marker.coordinate), {
        icon: markerIcon(marker),
        title: marker.title,
        keyboard: false,
      }).addTo(layer);
    });

    const liveMarker = props.markers.find((m) => m.kind === "live");
    if (!liveMarker) {
      if (liveMarkerRef.current) {
        liveMarkerRef.current.remove();
        liveMarkerRef.current = null;
        liveHeadingElRef.current = null;
        liveColorRef.current = null;
      }
      return;
    }

    if (liveMarkerRef.current && liveColorRef.current === liveMarker.color) {
      liveMarkerRef.current.setLatLng(toLatLng(liveMarker.coordinate));
      if (liveHeadingElRef.current && liveMarker.heading !== undefined) {
        liveHeadingElRef.current.style.transform = carTransform(liveMarker.heading);
      }
      return;
    }

    liveMarkerRef.current?.remove();
    const { icon, headingEl } = liveMarkerIcon(liveMarker);
    liveHeadingElRef.current = headingEl;
    liveColorRef.current = liveMarker.color;
    liveMarkerRef.current = L.marker(toLatLng(liveMarker.coordinate), {
      icon,
      title: liveMarker.title,
      keyboard: false,
      interactive: false,
      zIndexOffset: 1000,
    }).addTo(map);
  }, [props.markers]);

  useEffect(() => {
    const layer = bubblesRef.current;
    if (!layer) return;
    layer.clearLayers();
    props.bubbles.forEach((bubble) => {
      const content = document.createElement("div");
      content.className = "route-map-bubble";
      content.style.backgroundColor = bubble.color;
      content.style.color = bubble.textColor;
      content.style.borderColor = bubble.borderColor;
      content.style.borderWidth = bubble.selected ? "0" : "1px";

      const minutes = document.createElement("span");
      minutes.textContent = `${bubble.minutes} min`;
      content.appendChild(minutes);
      const label = document.createElement("small");
      label.textContent = bubble.label;
      label.style.color = bubble.textColor;
      content.appendChild(label);

      L.marker(toLatLng(bubble.coordinate), {
        icon: L.divIcon({
          className: "route-map-bubble-icon",
          html: content,
          iconAnchor: [40, 18],
        }),
        keyboard: false,
      })
        .on("click", bubble.onPress)
        .addTo(layer);
    });
  }, [props.bubbles]);

  return (
    <View style={[StyleSheet.absoluteFill, props.style]}>
      <div
        ref={containerRef}
        className="map-canvas-leaflet"
        role="application"
        aria-label="Flood and route map"
      />
    </View>
  );
});

function toLatLng(point: MapPoint): L.LatLngExpression {
  return [point.latitude, point.longitude];
}

function fromLatLng(point: L.LatLng): MapPoint {
  return { latitude: point.lat, longitude: point.lng };
}

function getRegion(map: LeafletMap): MapRegion {
  const bounds = map.getBounds();
  return {
    latitude: map.getCenter().lat,
    longitude: map.getCenter().lng,
    latitudeDelta: bounds.getNorth() - bounds.getSouth(),
    longitudeDelta: bounds.getEast() - bounds.getWest(),
  };
}

function zoomForDelta(latitudeDelta: number): number {
  return Math.max(4, Math.min(18, Math.log2(360 / Math.max(latitudeDelta, 0.0001))));
}

function carTransform(heading?: number): string {
  if (heading === undefined) return "none";
  const h = ((heading % 360) + 360) % 360;
  return h > 0 && h < 180 ? "scaleX(-1)" : "none";
}

function liveMarkerIcon(marker: MapCanvasProps["markers"][number]): {
  icon: L.DivIcon;
  headingEl: HTMLDivElement;
} {
  const root = document.createElement("div");
  root.className = "live-map-pin";

  const halo = document.createElement("div");
  halo.className = "live-map-halo";
  root.appendChild(halo);

  // A car instead of a dot. The emoji is drawn side-on facing left, so it is mirrored when the
  // car heads east instead of being rotated (rotating a side-on car turns it upside down).
  const headingEl = document.createElement("div");
  headingEl.className = "live-map-car";
  headingEl.textContent = "\u{1F697}";
  headingEl.style.transform = carTransform(marker.heading);
  root.appendChild(headingEl);

  return {
    icon: L.divIcon({
      className: "map-pin-icon live-map-pin-wrapper",
      html: root,
      iconSize: [52, 52],
      iconAnchor: [26, 26],
    }),
    headingEl,
  };
}

function markerIcon(marker: MapCanvasProps["markers"][number]): L.DivIcon {
  const root = document.createElement("div");
  if (marker.kind === "live") {
    root.className = "live-map-pin";
    const core = document.createElement("span");
    core.style.backgroundColor = marker.color;
    root.appendChild(core);
  } else if (marker.kind === "endpoint") {
    root.className =
      marker.endpointRole === "start" ? "start-map-marker" : "destination-map-pin";
    root.style.backgroundColor = marker.color;
    root.appendChild(document.createElement("span"));
  } else {
    root.className = "hotspot-map-pin";
    root.style.backgroundColor = marker.color;
    root.textContent = marker.label;
  }
  const isStart = marker.kind === "endpoint" && marker.endpointRole === "start";
  const size: [number, number] = isStart
    ? [20, 20]
    : marker.kind === "endpoint"
    ? [32, 40]
    : marker.kind === "live"
    ? [44, 44]
    : [24, 28];
  return L.divIcon({
    className: "map-pin-icon",
    html: root,
    iconSize: size,
    iconAnchor: [size[0] / 2, isStart ? size[1] / 2 : size[1]],
  });
}

export default MapCanvas;
