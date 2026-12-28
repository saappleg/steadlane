const TILE_SIZE = 256;
const MAX_STATIC_SIZE = 640;
const MAX_ZOOM = 20;
const MIN_ZOOM = 2;
const MAX_ROUTE_POINTS = 10_000;
const MAX_MERCATOR_LATITUDE = 85.05112878;
const BRAND_COLOR = "#123d38";
const SERVICE_AREA_BOUNDS = {
  minX: (-90 + 180) / 360,
  maxX: (-79 + 180) / 360,
  minY: null,
  maxY: null,
};

function project(longitude, latitude) {
  const safeLatitude = Math.max(-MAX_MERCATOR_LATITUDE, Math.min(MAX_MERCATOR_LATITUDE, latitude));
  const latitudeRadians = (safeLatitude * Math.PI) / 180;
  return {
    x: (longitude + 180) / 360,
    y: (1 - Math.asinh(Math.tan(latitudeRadians)) / Math.PI) / 2,
  };
}

SERVICE_AREA_BOUNDS.minY = project(-90, 43).y;
SERVICE_AREA_BOUNDS.maxY = project(-90, 35).y;

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function wrapWorldX(value) {
  let wrapped = value;
  while (wrapped < 0) wrapped += 1;
  while (wrapped > 1) wrapped -= 1;
  return wrapped;
}

function clampToServiceArea(view) {
  return {
    zoom: clamp(view.zoom, MIN_ZOOM, MAX_ZOOM),
    centerX: clamp(wrapWorldX(view.centerX), SERVICE_AREA_BOUNDS.minX, SERVICE_AREA_BOUNDS.maxX),
    centerY: clamp(view.centerY, SERVICE_AREA_BOUNDS.minY, SERVICE_AREA_BOUNDS.maxY),
  };
}

const DEFAULT_LABELS = {
  mapLabel: "Driving route map",
  mapControls: "Map controls",
  readyStatus: "Driving route map",
  waitingStatus: "Add a route to see the map.",
  mapErrorStatus: "Map unavailable. Route still shown.",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  fitRoute: "Fit route",
  fitShort: "Fit",
  centerOnDriver: "Center on driver",
  centerShort: "Center",
  expandMap: "Expand map",
  expandShort: "Expand",
  closeExpandedMap: "Close expanded map",
  closeShort: "Close",
};

function normalizeRoute(route) {
  const geometry = route?.geometry ?? route?.routeGeometry ?? route;
  if (
    geometry?.type !== "LineString" ||
    !Array.isArray(geometry.coordinates) ||
    geometry.coordinates.length < 2 ||
    geometry.coordinates.length > MAX_ROUTE_POINTS
  ) {
    throw new TypeError("The route map needs a valid GeoJSON LineString.");
  }

  let signature = geometry.coordinates.length;
  const points = geometry.coordinates.map((coordinate) => {
    if (
      !Array.isArray(coordinate) || coordinate.length < 2 ||
      !Number.isFinite(coordinate[0]) || !Number.isFinite(coordinate[1]) ||
      coordinate[0] < -180 || coordinate[0] > 180 ||
      coordinate[1] < -90 || coordinate[1] > 90
    ) {
      throw new TypeError("The route map received an invalid coordinate.");
    }
    const point = project(coordinate[0], coordinate[1]);
    signature = (signature * 31 + Math.round(point.x * 1e7) + Math.round(point.y * 1e7)) | 0;
    return point;
  });

  for (let index = 1; index < points.length; index += 1) {
    const difference = points[index].x - points[index - 1].x;
    if (difference > 0.5) points[index].x -= 1;
    if (difference < -0.5) points[index].x += 1;
  }
  const routeCenterX = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const stops = (Array.isArray(route?.stops) ? route.stops : []).map((stop) => {
    const latitude = Number(stop?.lat ?? stop?.latitude);
    const longitude = Number(stop?.lon ?? stop?.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      throw new TypeError("The route map received an invalid stop coordinate.");
    }
    const point = project(longitude, latitude);
    while (point.x - routeCenterX > 0.5) point.x -= 1;
    while (point.x - routeCenterX < -0.5) point.x += 1;
    signature = (signature * 31 + Math.round(point.x * 1e7) + Math.round(point.y * 1e7)) | 0;
    return point;
  });
  return { points, stops, signature };
}

function makeAttribution() {
  const attribution = document.createElement("p");
  attribution.className = "route-map__attribution";
  const link = document.createElement("a");
  link.href = "https://maps.google.com/help/terms_maps/";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Map data © Google";
  attribution.append(link);
  return attribution;
}

function makeSvgElement(name) {
  return document.createElementNS("http://www.w3.org/2000/svg", name);
}

/**
 * Draw a route GeoJSON LineString over a proxied Google Static Maps image.
 * Request dimensions are capped and scaled to the displayed map so the route
 * overlay stays aligned with the static map.
 *
 * Optional controls add zoom, fit, driver-center, drag pan, and an expanded
 * map view. Without options the component keeps its original route-only API.
 */
export function createRouteMap(element, options = {}) {
  if (!(element instanceof HTMLElement)) throw new TypeError("A map container element is required.");

  const settings = options && typeof options === "object" ? options : {};
  const labels = { ...DEFAULT_LABELS, ...(settings.labels && typeof settings.labels === "object" ? settings.labels : {}) };
  const showControls = settings.controls === true || settings.fullscreen === true;
  const allowFullscreen = settings.fullscreen === true;
  const fillContainer = settings.fill === true;
  const fitPadding = Number.isFinite(Number(settings.fitPadding)) && Number(settings.fitPadding) > 0
    ? Number(settings.fitPadding)
    : null;

  const canvas = document.createElement("div");
  canvas.className = showControls ? "route-map__canvas route-map__canvas--interactive" : "route-map__canvas";
  canvas.setAttribute("role", "group");
  canvas.setAttribute("aria-label", labels.mapLabel);
  Object.assign(canvas.style, {
    position: "relative",
    width: "100%",
    height: "100%",
    minHeight: fillContainer ? "0px" : "220px",
    overflow: "hidden",
    background: "#f2f3ef",
  });

  const mapLayer = document.createElement("div");
  mapLayer.className = "route-map__map";
  Object.assign(mapLayer.style, { position: "absolute", inset: "0", overflow: "hidden" });

  const routeLayer = makeSvgElement("svg");
  routeLayer.classList.add("route-map__route");
  routeLayer.setAttribute("aria-hidden", "true");
  Object.assign(routeLayer.style, { position: "absolute", inset: "0", width: "100%", height: "100%", overflow: "hidden" });

  const halo = makeSvgElement("path");
  halo.setAttribute("fill", "none");
  halo.setAttribute("stroke", "#ffffff");
  halo.setAttribute("stroke-width", "8");
  halo.setAttribute("stroke-linecap", "round");
  halo.setAttribute("stroke-linejoin", "round");

  const path = makeSvgElement("path");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", BRAND_COLOR);
  path.setAttribute("stroke-width", "4");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");

  const pickupMarker = makeSvgElement("g");
  pickupMarker.classList.add("route-map__pickup-marker");
  const pickupCircle = makeSvgElement("circle");
  pickupCircle.setAttribute("r", "11");
  pickupCircle.setAttribute("fill", "#ffffff");
  pickupCircle.setAttribute("stroke", BRAND_COLOR);
  pickupCircle.setAttribute("stroke-width", "3");
  const pickupLetter = makeSvgElement("text");
  pickupLetter.setAttribute("text-anchor", "middle");
  pickupLetter.setAttribute("dominant-baseline", "central");
  pickupLetter.setAttribute("fill", BRAND_COLOR);
  pickupLetter.setAttribute("font-size", "11");
  pickupLetter.setAttribute("font-weight", "700");
  pickupLetter.textContent = "A";
  pickupMarker.append(pickupCircle, pickupLetter);

  const destinationMarker = makeSvgElement("g");
  destinationMarker.classList.add("route-map__destination-marker");
  const destinationHalo = makeSvgElement("rect");
  destinationHalo.setAttribute("x", "-11");
  destinationHalo.setAttribute("y", "-11");
  destinationHalo.setAttribute("width", "22");
  destinationHalo.setAttribute("height", "22");
  destinationHalo.setAttribute("rx", "5");
  destinationHalo.setAttribute("fill", "#ffffff");
  const destinationSquare = makeSvgElement("rect");
  destinationSquare.setAttribute("x", "-8");
  destinationSquare.setAttribute("y", "-8");
  destinationSquare.setAttribute("width", "16");
  destinationSquare.setAttribute("height", "16");
  destinationSquare.setAttribute("rx", "3");
  destinationSquare.setAttribute("fill", BRAND_COLOR);
  const destinationLetter = makeSvgElement("text");
  destinationLetter.setAttribute("text-anchor", "middle");
  destinationLetter.setAttribute("dominant-baseline", "central");
  destinationLetter.setAttribute("fill", "#ffffff");
  destinationLetter.setAttribute("font-size", "10");
  destinationLetter.setAttribute("font-weight", "700");
  destinationLetter.textContent = "B";
  destinationMarker.append(destinationHalo, destinationSquare, destinationLetter);

  const stopLayer = makeSvgElement("g");
  stopLayer.setAttribute("aria-hidden", "true");

  const driverLayer = makeSvgElement("g");
  driverLayer.setAttribute("aria-hidden", "true");
  const driverBadge = makeSvgElement("circle");
  driverBadge.setAttribute("r", "16");
  driverBadge.setAttribute("fill", "#ffffff");
  driverBadge.setAttribute("stroke", BRAND_COLOR);
  driverBadge.setAttribute("stroke-width", "3");
  const driverCar = makeSvgElement("g");
  driverCar.setAttribute("fill", BRAND_COLOR);
  const carBody = makeSvgElement("rect");
  carBody.setAttribute("x", "-6.5");
  carBody.setAttribute("y", "-9");
  carBody.setAttribute("width", "13");
  carBody.setAttribute("height", "18");
  carBody.setAttribute("rx", "4");
  const carWindshield = makeSvgElement("rect");
  carWindshield.setAttribute("x", "-4.5");
  carWindshield.setAttribute("y", "-4.5");
  carWindshield.setAttribute("width", "9");
  carWindshield.setAttribute("height", "5");
  carWindshield.setAttribute("rx", "1.2");
  carWindshield.setAttribute("fill", "#ffffff");
  const carRearWindow = makeSvgElement("rect");
  carRearWindow.setAttribute("x", "-4.5");
  carRearWindow.setAttribute("y", "2.5");
  carRearWindow.setAttribute("width", "9");
  carRearWindow.setAttribute("height", "3");
  carRearWindow.setAttribute("rx", "1");
  carRearWindow.setAttribute("fill", "#ffffff");
  driverCar.append(carBody, carWindshield, carRearWindow);
  driverLayer.append(driverBadge, driverCar);
  driverLayer.style.display = "none";

  routeLayer.append(halo, path, pickupMarker, destinationMarker, stopLayer, driverLayer);

  const status = document.createElement("p");
  status.className = "route-map__status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.textContent = labels.waitingStatus;
  status.hidden = !labels.waitingStatus;
  Object.assign(status.style, {
    position: "absolute",
    top: "0.75rem",
    left: "0.75rem",
    margin: "0",
    padding: "0.4rem 0.6rem",
    background: "rgba(255, 255, 255, 0.94)",
    color: "#23312f",
    font: "inherit",
    zIndex: "1",
  });

  const attribution = makeAttribution();
  Object.assign(attribution.style, {
    position: "absolute",
    right: "0.4rem",
    bottom: "0.4rem",
    margin: "0",
    padding: "0.25rem 0.4rem",
    background: "rgba(255, 255, 255, 0.94)",
    color: "#23312f",
    fontSize: "0.72rem",
    lineHeight: "1.3",
    zIndex: "1",
  });

  canvas.append(mapLayer, routeLayer, status, attribution);

  let route = null;
  let driverLocation = null;
  let manualView = null;
  let destroyed = false;
  let resizeObserver = null;
  let expanded = false;
  let dragState = null;

  let viewport = "";
  let pending;
  let objectUrl;
  function resetImage() {
    pending?.abort();
    pending = null;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
    viewport = "";
    mapLayer.replaceChildren();
  }

  function projectDriver() {
    if (!driverLocation || !route) return null;
    const projectedDriver = project(driverLocation.longitude, driverLocation.latitude);
    const routeCenterX = route.points.reduce((sum, point) => sum + point.x, 0) / route.points.length;
    while (projectedDriver.x - routeCenterX > 0.5) projectedDriver.x -= 1;
    while (projectedDriver.x - routeCenterX < -0.5) projectedDriver.x += 1;
    return projectedDriver;
  }

  function requestSize(width, height) {
    const scale = Math.min(1, MAX_STATIC_SIZE / Math.max(1, width, height));
    return {
      width: Math.max(1, Math.min(MAX_STATIC_SIZE, Math.round(width * scale))),
      height: Math.max(1, Math.min(MAX_STATIC_SIZE, Math.round(height * scale))),
    };
  }

  function fitView() {
    if (!route) return null;
    const bounds = (expanded ? canvas : element).getBoundingClientRect();
    const width = Math.max(1, Math.round(bounds.width || 640));
    const height = Math.max(1, Math.round(bounds.height || 320));
    const request = requestSize(width, height);
    const renderScaleX = width / request.width;
    const renderScaleY = height / request.height;
    const padding = fitPadding ?? Math.min(44, Math.max(24, Math.round(Math.min(width, height) * 0.12)));
    const projectedDriver = projectDriver();
    const boundsPoints = [...route.points, ...route.stops, ...(projectedDriver ? [projectedDriver] : [])];
    const minX = Math.min(...boundsPoints.map((point) => point.x));
    const maxX = Math.max(...boundsPoints.map((point) => point.x));
    const minY = Math.min(...boundsPoints.map((point) => point.y));
    const maxY = Math.max(...boundsPoints.map((point) => point.y));
    const spanX = Math.max(maxX - minX, 0.00002);
    const spanY = Math.max(maxY - minY, 0.00002);
    const availableWidth = Math.max(64, width - padding * 2);
    const availableHeight = Math.max(64, height - padding * 2);
    const fitScale = Math.min(
      availableWidth / (spanX * TILE_SIZE * renderScaleX),
      availableHeight / (spanY * TILE_SIZE * renderScaleY),
    );
    const zoom = clamp(Math.floor(Math.log2(Math.max(1, fitScale))), MIN_ZOOM, MAX_ZOOM);
    return {
      zoom,
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      width,
      height,
      requestWidth: request.width,
      requestHeight: request.height,
    };
  }

  function currentView() {
    const fit = fitView();
    if (!fit) return null;
    if (!manualView) return fit;
    return {
      ...fit,
      zoom: clamp(manualView.zoom, MIN_ZOOM, MAX_ZOOM),
      centerX: manualView.centerX,
      centerY: manualView.centerY,
    };
  }

  function applyManualView(nextView) {
    if (!nextView) return;
    manualView = clampToServiceArea(nextView);
  }

  const controls = showControls ? document.createElement("div") : null;
  const controlButtons = {};
  if (controls) {
    controls.className = "route-map__controls";
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", labels.mapControls);
    const addControl = (key, className, text, ariaLabel, handler) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `route-map__control ${className}`;
      button.textContent = text;
      button.setAttribute("aria-label", ariaLabel);
      button.title = ariaLabel;
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        handler();
      });
      controls.append(button);
      controlButtons[key] = button;
      return button;
    };
    addControl("zoomIn", "route-map__control--symbol", "+", labels.zoomIn, () => zoomBy(1));
    addControl("zoomOut", "route-map__control--symbol", "−", labels.zoomOut, () => zoomBy(-1));
    addControl("fit", "route-map__control--text", labels.fitShort, labels.fitRoute, () => {
      manualView = null;
      render();
    });
    addControl("center", "route-map__control--text", labels.centerShort, labels.centerOnDriver, () => centerOnDriver());
    if (allowFullscreen) {
      addControl("expand", "route-map__control--text", labels.expandShort, labels.expandMap, () => setExpanded(!expanded));
    }
    canvas.append(controls);
  }

  function syncControls() {
    if (!controls) return;
    const hasRoute = Boolean(route);
    for (const key of ["zoomIn", "zoomOut", "fit"]) {
      if (controlButtons[key]) controlButtons[key].disabled = !hasRoute;
    }
    if (controlButtons.center) {
      controlButtons.center.hidden = !driverLocation;
      controlButtons.center.disabled = !hasRoute || !driverLocation;
    }
    if (controlButtons.expand) {
      controlButtons.expand.disabled = !hasRoute;
      controlButtons.expand.textContent = expanded ? labels.closeShort : labels.expandShort;
      const label = expanded ? labels.closeExpandedMap : labels.expandMap;
      controlButtons.expand.setAttribute("aria-label", label);
      controlButtons.expand.title = label;
      controlButtons.expand.setAttribute("aria-expanded", String(expanded));
    }
  }

  function zoomBy(delta) {
    const view = currentView();
    if (!view) return;
    applyManualView({
      zoom: view.zoom + delta,
      centerX: view.centerX,
      centerY: view.centerY,
    });
    render();
  }

  function centerOnDriver() {
    const view = currentView();
    const projectedDriver = projectDriver();
    if (!view || !projectedDriver) return;
    applyManualView({
      zoom: Math.max(view.zoom, 15),
      centerX: projectedDriver.x,
      centerY: projectedDriver.y,
    });
    render();
  }

  function setExpanded(next, { restoreFocus = true } = {}) {
    const target = allowFullscreen && route ? next === true : false;
    if (expanded === target) {
      syncControls();
      return;
    }
    expanded = target;
    dragState = null;
    canvas.classList.remove("route-map__canvas--dragging");
    mapLayer.style.transform = "";
    routeLayer.style.transform = "";
    canvas.classList.toggle("route-map--expanded", expanded);
    document.body.classList.toggle("map-expanded", expanded);
    syncControls();
    if (expanded) {
      window.requestAnimationFrame(() => {
        if (!destroyed && expanded) render();
        if (!destroyed && expanded && controlButtons.expand?.isConnected) controlButtons.expand.focus();
      });
    } else {
      render();
      if (restoreFocus && !destroyed && controlButtons.expand?.isConnected) controlButtons.expand.focus();
    }
  }

  function onKeyDown(event) {
    if (!expanded) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setExpanded(false);
      return;
    }
    if (event.key !== "Tab" || !controls) return;
    const items = [...controls.querySelectorAll("button:not([hidden]):not(:disabled)")];
    if (!items.length) return;
    const activeIndex = items.indexOf(document.activeElement);
    const movingBackward = event.shiftKey;
    if (activeIndex === -1 || (movingBackward ? activeIndex === 0 : activeIndex === items.length - 1)) {
      event.preventDefault();
      (movingBackward ? items[items.length - 1] : items[0]).focus();
    }
  }
  if (allowFullscreen) document.addEventListener("keydown", onKeyDown);

  function render() {
    if (destroyed || !route) return;
    const view = currentView();
    if (!view) return;
    const {
      width, height, requestWidth, requestHeight, zoom,
      centerX: centerNormX, centerY: centerNormY,
    } = view;
    const worldScaleX = 2 ** zoom * TILE_SIZE * (width / requestWidth);
    const worldScaleY = 2 ** zoom * TILE_SIZE * (height / requestHeight);
    const leftWorld = centerNormX * worldScaleX - width / 2;
    const topWorld = centerNormY * worldScaleY - height / 2;

    routeLayer.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * centerNormY))) * 180 / Math.PI;
    const lng = centerNormX * 360 - 180;
    const staticUrl = "/api/map/static?" + new URLSearchParams({
      lat: lat.toFixed(6), lng: lng.toFixed(6), zoom, width: requestWidth, height: requestHeight,
    });
    const requestKey = staticUrl;
    if (viewport !== requestKey) {
      resetImage();
      viewport = requestKey;
      pending = new AbortController();
      const signal = pending.signal;
      fetch(staticUrl, { signal }).then(async response => {
        if (signal.aborted) return;
        if (!response.ok || response.status === 204) throw new Error();
        const blob = await response.blob();
        if (signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        const image = document.createElement("img");
        image.alt = "";
        image.setAttribute("aria-hidden", "true");
        image.src = objectUrl;
        Object.assign(image.style, { width: "100%", height: "100%", display: "block" });
        image.addEventListener("error", () => {
          if (!destroyed && viewport === requestKey) {
            status.textContent = labels.mapErrorStatus;
            status.hidden = false;
          }
        }, { once: true });
        mapLayer.append(image);
      }).catch(() => {
        if (signal.aborted) return;
        viewport = "";
        status.textContent = labels.mapErrorStatus;
        status.hidden = false;
      });
    }

    const screenPoints = route.points.map((point) => ({
      x: point.x * worldScaleX - leftWorld,
      y: point.y * worldScaleY - topWorld,
    }));
    const screenStops = route.stops.map((point) => ({
      x: point.x * worldScaleX - leftWorld,
      y: point.y * worldScaleY - topWorld,
    }));
    const pathData = screenPoints.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ");
    halo.setAttribute("d", pathData);
    path.setAttribute("d", pathData);
    const first = screenPoints[0];
    pickupMarker.setAttribute("transform", `translate(${first.x.toFixed(2)} ${first.y.toFixed(2)})`);
    const last = screenPoints[screenPoints.length - 1];
    destinationMarker.setAttribute("transform", `translate(${last.x.toFixed(2)} ${last.y.toFixed(2)})`);
    stopLayer.replaceChildren();
    screenStops.forEach((point, index) => {
      const group = makeSvgElement("g");
      group.setAttribute("transform", `translate(${point.x.toFixed(2)} ${point.y.toFixed(2)})`);
      const marker = makeSvgElement("circle");
      marker.setAttribute("r", "9");
      marker.setAttribute("fill", "#ffffff");
      marker.setAttribute("stroke", BRAND_COLOR);
      marker.setAttribute("stroke-width", "2");
      const label = makeSvgElement("text");
      label.setAttribute("text-anchor", "middle");
      label.setAttribute("dominant-baseline", "central");
      label.setAttribute("fill", BRAND_COLOR);
      label.setAttribute("font-size", "9");
      label.setAttribute("font-weight", "700");
      label.textContent = String(index + 1);
      group.append(marker, label);
      stopLayer.append(group);
    });
    driverLayer.removeAttribute("transform");
    const projectedDriver = projectDriver();
    driverLayer.style.display = projectedDriver ? "" : "none";
    if (projectedDriver) {
      const screenDriver = {
        x: projectedDriver.x * worldScaleX - leftWorld,
        y: projectedDriver.y * worldScaleY - topWorld,
      };
      driverLayer.setAttribute("transform", `translate(${screenDriver.x.toFixed(2)} ${screenDriver.y.toFixed(2)})`);
    }
    status.textContent = labels.readyStatus;
    status.hidden = !labels.readyStatus;
    syncControls();
  }

  function onPointerDown(event) {
    if (!showControls || !route || dragState) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.pointerType === "touch" && !expanded) return;
    if (event.target instanceof Element && event.target.closest("button")) return;
    const view = currentView();
    if (!view) return;
    dragState = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      zoom: view.zoom,
      centerX: view.centerX,
      centerY: view.centerY,
    };
    canvas.classList.add("route-map__canvas--dragging");
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is unavailable in some older browsers; dragging still works while over the map.
    }
  }

  function onPointerMove(event) {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    dragState.lastX = event.clientX;
    dragState.lastY = event.clientY;
    const dx = event.clientX - dragState.startX;
    const dy = event.clientY - dragState.startY;
    const transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    mapLayer.style.transform = transform;
    routeLayer.style.transform = transform;
  }

  function finishDrag(event, applyView) {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    const drag = dragState;
    dragState = null;
    canvas.classList.remove("route-map__canvas--dragging");
    mapLayer.style.transform = "";
    routeLayer.style.transform = "";
    try {
      canvas.releasePointerCapture(drag.pointerId);
    } catch {
      // Capture may already be released by the browser.
    }
    if (!applyView) return;
    const dx = drag.lastX - drag.startX;
    const dy = drag.lastY - drag.startY;
    if (!dx && !dy) return;
    const fit = fitView();
    if (!fit) return;
    const worldScaleX = 2 ** drag.zoom * TILE_SIZE * (fit.width / fit.requestWidth);
    const worldScaleY = 2 ** drag.zoom * TILE_SIZE * (fit.height / fit.requestHeight);
    applyManualView({
      zoom: drag.zoom,
      centerX: drag.centerX - dx / worldScaleX,
      centerY: drag.centerY - dy / worldScaleY,
    });
    render();
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", (event) => finishDrag(event, true));
  canvas.addEventListener("pointercancel", (event) => finishDrag(event, false));

  function onWindowResize() {
    if (!destroyed && expanded) render();
  }
  window.addEventListener("resize", onWindowResize);

  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(() => {
      if (destroyed || !element.isConnected) return;
      if (!expanded && (element.clientWidth === 0 || element.clientHeight === 0)) return;
      render();
    });
    resizeObserver.observe(element);
  } else {
    window.addEventListener("resize", render);
  }

  element.append(canvas);
  syncControls();

  return Object.freeze({
    setRoute(nextRoute) {
      if (destroyed) return;
      const normalized = normalizeRoute(nextRoute);
      if (!route || route.signature !== normalized.signature) manualView = null;
      route = normalized;
      render();
    },

    setDriverLocation(location) {
      if (destroyed) return;
      const latitude = Number(location?.latitude);
      const longitude = Number(location?.longitude);
      if (
        !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180
      ) {
        throw new TypeError("The live map received an invalid driver location.");
      }
      driverLocation = { latitude, longitude };
      render();
    },

    clearDriverLocation() {
      if (destroyed) return;
      driverLocation = null;
      if (route) render();
      else {
        driverLayer.removeAttribute("transform");
        driverLayer.style.display = "none";
        syncControls();
      }
    },

    clearRoute() {
      if (destroyed) return;
      route = null;
      driverLocation = null;
      manualView = null;
      if (expanded) setExpanded(false, { restoreFocus: false });
      resetImage();
      for (const shape of [halo, path]) shape.removeAttribute("d");
      pickupMarker.removeAttribute("transform");
      destinationMarker.removeAttribute("transform");
      stopLayer.replaceChildren();
      driverLayer.removeAttribute("transform");
      driverLayer.style.display = "none";
      status.textContent = labels.waitingStatus;
      status.hidden = !labels.waitingStatus;
      syncControls();
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (expanded) document.body.classList.remove("map-expanded");
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onWindowResize);
      if (resizeObserver) resizeObserver.disconnect();
      else window.removeEventListener("resize", render);
      resetImage();
      canvas.remove();
    },
  });
}
