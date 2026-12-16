/* Sevilla a la sombra: interfaz del visor. */
"use strict";
(() => {
const $ = (s) => document.querySelector(s);
let V = +(localStorage.getItem("ritmo") || 1.2);   // m/s, velocidad a pie (1,2 normal; 0,9 tranquilo)
const ESTILO_VECTORIAL = "https://tiles.openfreemap.org/styles/positron";
const ESTILO_RASTER = {
  version: 8, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: { carto: { type: "raster", tileSize: 256, maxzoom: 19,
    tiles: ["a", "b", "c", "d"].map((s) => `https://${s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png`),
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · © <a href="https://carto.com/attributions">CARTO</a>' } },
  layers: [{ id: "carto", type: "raster", source: "carto" }],
};
const COLOR_SOL = ["interpolate", ["linear"], null, 0, "#2b6c8c", 35, "#8fb3bf", 60, "#e3c26f", 80, "#d9822b", 100, "#a61e22"];

let idioma = (location.hash.includes("l=en") || (!localStorage.getItem("idioma") && navigator.language && !navigator.language.startsWith("es"))) ? "en" : (localStorage.getItem("idioma") || "es");
const T = (k, ...a) => { const v = (TEXTOS[idioma] || TEXTOS.es)[k]; return typeof v === "function" ? v(...a) : v; };

let grafo = null, mapa = null, hora = 17, beta = 3, modo = "ruta";
let origen = null, destino = null, esperando = "origen";   // {lon, lat, nodo}
let refugios = { type: "FeatureCollection", features: [] }, fuentes = { type: "FeatureCollection", features: [] };
const marcas = {};

/* ---------- hora ---------- */
function horaSevilla() {
  const p = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date());
  const h = +p.find((x) => x.type === "hour").value, m = +p.find((x) => x.type === "minute").value;
  return h + Math.floor(m / 15) / 4;
}
function mesSevilla() { return +new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", month: "numeric" }).format(new Date()); }
const fmtHora = (h) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
const deNoche = (h) => h < 8.5 || h > 21.5;

/* ---------- arranque ---------- */
async function iniciar() {
  aplicarIdioma();
  leerHash();
  const estilo = await fetch(ESTILO_VECTORIAL, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok ? ESTILO_VECTORIAL : ESTILO_RASTER).catch(() => ESTILO_RASTER);
  mapa = new maplibregl.Map({ container: "mapa", style: estilo, center: [-5.9926, 37.3886], zoom: 13.4, minZoom: 11, maxZoom: 19,
    maxBounds: [[-6.25, 37.22], [-5.7, 37.56]], attributionControl: { compact: true }, pitchWithRotate: false, dragRotate: false });
  const mapaListo = new Promise((r) => mapa.once("load", r));
  mapa.touchZoomRotate.disableRotation();
  mapa.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  mapa.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");

  const [meta, buf, ref, fue] = await Promise.all([
    fetch("data/red.json").then((r) => r.json()),
    fetch("data/red.bin").then((r) => r.arrayBuffer()),
    fetch("data/refugios.geojson").then((r) => r.json()).catch(() => refugios),
    fetch("data/fuentes.geojson").then((r) => r.json()).catch(() => fuentes),
  ]);
  grafo = new Grafo(meta, buf);
  refugios = ref; fuentes = fue;
  const $h = $("#hora"); $h.min = Math.min(9, grafo.horas[0]); $h.max = Math.max(21, grafo.horas[grafo.horas.length - 1]);
  await mapaListo;
  capas();
  if (!leerHash.hayHora) hora = Math.min(+$h.max, Math.max(+$h.min, horaSevilla()));
  ponerHora(hora, false);
  if (mesSevilla() < 5 || mesSevilla() > 9) aviso(T("temporada"));
  if (origen && ponerPunto("origen", origen.lon, origen.lat, false)) $("#txt-origen").value = coordTxt(origen.lon, origen.lat);
  if (destino && ponerPunto("destino", destino.lon, destino.lat, false)) $("#txt-destino").value = coordTxt(destino.lon, destino.lat);
  if (origen && destino) { calcularRuta(); encuadrar(); }
  else ayuda();
  $("#cargando").classList.add("fuera");
  setTimeout(() => $("#cargando").remove(), 600);
  eventos();
  tiempo();
}

/* Etiquetas del mapa base en el idioma del visor (el estilo trae nombres en inglés). */
function etiquetasMapa() {
  if (!mapa || !mapa.getStyle()) return;
  const campo = ["coalesce", ["get", "name:" + idioma], ["get", "name"]];
  for (const l of mapa.getStyle().layers) {
    if (l.type !== "symbol" || l.source === "refugios") continue;
    const tf = mapa.getLayoutProperty(l.id, "text-field");
    if (tf && JSON.stringify(tf).includes("name")) mapa.setLayoutProperty(l.id, "text-field", campo);
  }
}

function capas() {
  etiquetasMapa();
  let antes = mapa.getStyle().layers.find((l) => l.type === "symbol")?.id;
  mapa.addSource("red", { type: "geojson", data: grafo.geojson(), tolerance: 0.3 });
  mapa.addLayer({ id: "red", type: "line", source: "red", layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 12, 0.6, 15, 2.2, 18, 7], "line-opacity": 0.9 } }, antes);
  mapa.addSource("ruta-corta", { type: "geojson", data: vacio() });
  mapa.addLayer({ id: "ruta-corta", type: "line", source: "ruta-corta", layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#1d1b18", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 2, 17, 4], "line-dasharray": [1, 1.6], "line-opacity": 0.75 } });
  mapa.addSource("ruta", { type: "geojson", data: vacio() });
  mapa.addLayer({ id: "ruta-borde", type: "line", source: "ruta", layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#1d1b18", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 6, 17, 12] } });
  mapa.addLayer({ id: "ruta", type: "line", source: "ruta", layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": colorSol(["*", 100, ["get", "sol"]]), "line-width": ["interpolate", ["linear"], ["zoom"], 12, 3.5, 17, 8] } });
  mapa.addSource("fuentes", { type: "geojson", data: fuentes });
  mapa.addLayer({ id: "fuentes", type: "circle", source: "fuentes", minzoom: 14,
    paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 14, 2.5, 18, 6], "circle-color": "#1f5f9e", "circle-stroke-color": "#fff", "circle-stroke-width": 1 } });
  mapa.addSource("refugios", { type: "geojson", data: refugios });
  mapa.addLayer({ id: "refugios", type: "circle", source: "refugios",
    paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 4, 16, 9], "circle-stroke-width": 2, "circle-stroke-color": "#1d1b18",
      "circle-color": ["case", ["get", "abierto"], "#2e8b57", "#c9c3b8"] } });
  mapa.addLayer({ id: "refugios-txt", type: "symbol", source: "refugios", minzoom: 14.5,
    layout: { "text-field": ["get", "nombre"], "text-size": 12, "text-offset": [0, 1.1], "text-anchor": "top", "text-max-width": 9,
      "text-font": ["Noto Sans Regular"], "text-optional": true },
    paint: { "text-color": "#1d1b18", "text-halo-color": "#fbf8f1", "text-halo-width": 1.5 } });
  // Edificios en 3D con la altura del mapa base (OpenMapTiles), si el estilo vectorial está disponible
  if (mapa.getSource("openmaptiles")) {
    mapa.addLayer({ id: "edificios-3d", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building", minzoom: 14,
      layout: { visibility: "none" },
      paint: { "fill-extrusion-color": "#e6dfd2", "fill-extrusion-opacity": 0.85,
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 9], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0] } }, "ruta-corta");
    $("#l-3d").hidden = false;
  }
  mapa.on("click", "refugios", (e) => popupRefugio(e.features[0]));
  mapa.on("click", "fuentes", (e) => popupFuente(e.features[0]));
  mapa.on("mouseenter", "fuentes", () => mapa.getCanvas().style.cursor = "pointer");
  mapa.on("mouseleave", "fuentes", () => mapa.getCanvas().style.cursor = "");
  mapa.on("mouseenter", "refugios", () => mapa.getCanvas().style.cursor = "pointer");
  mapa.on("mouseleave", "refugios", () => mapa.getCanvas().style.cursor = "");
}
const vacio = () => ({ type: "FeatureCollection", features: [] });
function colorSol(valor) { const c = COLOR_SOL.slice(); c[2] = valor; return c; }

/* Expresión del % al sol interpolado entre las dos horas calculadas que rodean a h. */
function exprSol(h) {
  const H = grafo.horas;
  if (h <= H[0]) return ["get", "s" + H[0]];
  if (h >= H[H.length - 1]) return ["get", "s" + H[H.length - 1]];
  let i = 1; while (H[i] < h) i++;
  const w = (h - H[i - 1]) / (H[i] - H[i - 1]);
  if (w === 0) return ["get", "s" + H[i - 1]];
  if (w === 1) return ["get", "s" + H[i]];
  return ["+", ["*", 1 - w, ["get", "s" + H[i - 1]]], ["*", w, ["get", "s" + H[i]]]];
}

/* ---------- hora ---------- */
function ponerHora(h, recalcular = true) {
  hora = h; $("#hora").value = h; $("#hora-txt").textContent = fmtHora(h);
  const noche = deNoche(h);
  mapa.setPaintProperty("red", "line-color", noche ? "#8d96a0" : colorSol(exprSol(h)));
  if (noche) $("#resumen-hora").innerHTML = T("noche");
  else {
    const r = grafo.solMedio(h);
    $("#resumen-hora").innerHTML = T("resumen", fmtHora(h), Math.round(100 * (1 - r.alSol / r.total)), Math.round((r.total - r.alSol) / 1000).toLocaleString(idioma));
  }
  for (const f of refugios.features) f.properties.abierto = abierto(f.properties, h);
  mapa.getSource("refugios")?.setData(refugios);
  if (recalcular) { if (modo === "ruta" && origen && destino) calcularRuta(); escribirHash(); }
}
function abierto(p, h) {
  const dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", weekday: "short" }).format(new Date()));
  const dias = (p.dias || "L-D").toUpperCase();
  if (dias === "L-V" && (dia === 0 || dia === 6)) return false;
  if (dias === "L-S" && dia === 0) return false;
  if (dias === "M-S" && (dia === 0 || dia === 1)) return false;
  return h >= +p.h_ini && h < +p.h_fin;
}

/* ---------- puntos y rutas ---------- */
function ponerPunto(cual, lon, lat, calcular = true) {
  const c = grafo.cercano(lon, lat);
  if (!c) { aviso(T("fuera")); return false; }
  const p = { lon, lat, nodo: c.nodo };
  if (cual === "origen") origen = p; else destino = p;
  if (!marcas[cual]) {
    const el = document.createElement("div");
    el.innerHTML = `<div class="pin ${cual === "origen" ? "o" : "d"}"><span>${cual === "origen" ? "A" : "B"}</span></div>`;
    marcas[cual] = new maplibregl.Marker({ element: el, draggable: true, anchor: "bottom" }).setLngLat([lon, lat]).addTo(mapa);
    marcas[cual].on("dragend", () => { const ll = marcas[cual].getLngLat(); if (ponerPunto(cual, ll.lng, ll.lat)) $("#txt-" + cual).value = coordTxt(ll.lng, ll.lat); });
  } else marcas[cual].setLngLat([lon, lat]);
  if (calcular) {
    if (modo === "ruta" && origen && destino) calcularRuta();
    escribirHash();
  }
  ayuda();
  return true;
}
const coordTxt = (lon, lat) => `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

function calcularRuta() {
  if (!origen || !destino) return;
  const h = deNoche(hora) ? 12 : hora;
  const corta = grafo.ruta(origen.nodo, destino.nodo, h, 1);
  const sombra = grafo.ruta(origen.nodo, destino.nodo, h, deNoche(hora) ? 1 : beta);
  if (!corta || !sombra) { mostrar("#resultado", `<p>${T("sin_ruta")}</p>`); return; }
  pintarRuta(sombra, corta);
  const tC = corta.largo / V / 60, tS = sombra.largo / V / 60;
  const pc = (r) => Math.round(100 * r.alSol / Math.max(r.largo, 1));
  const iguales = Math.abs(corta.largo - sombra.largo) < 1;
  const ahorro = Math.max(0, Math.round((corta.alSol - sombra.alSol) / 10) * 10);
  const fila = (cls, nombre, r, t) => `<div class="opcion ${cls}"><b>${nombre}</b><span class="grande">${Math.round(t)} ${T("min")}</span>
    <span>${(r.largo / 1000).toLocaleString(idioma, { maximumFractionDigits: 1 })} km · <b>${pc(r)}${T("pct")}</b> ${T("m_sol")}</span>
    <span class="barra"><i style="width:${pc(r)}%"></i></span></div>`;
  let html = `<div class="opciones">${fila("sombra", T("ruta_sombra"), sombra, tS)}${iguales ? "" : fila("corta", T("ruta_corta"), corta, tC)}</div>`;
  html += `<p class="conclusion">${deNoche(hora) ? T("noche") : iguales ? T("igual") : T("ganas", ahorro.toLocaleString(idioma), Math.round(tS) - Math.round(tC))}</p>`;
  if (!deNoche(hora)) html += perfilDia();
  html += `<button id="btn-compartir" class="txt peque">${T("compartir")}</button>`;
  mostrar("#resultado", html);
  document.querySelectorAll("#perfil [data-h]").forEach((g) => g.onclick = () => ponerHora(+g.dataset.h));
  $("#btn-compartir").onclick = compartir;
}

/* Sol de la ruta por la sombra a cada hora calculada: ¿a qué hora conviene salir? */
function perfilDia() {
  const H = []; for (let h = Math.ceil(+$("#hora").min); h <= Math.floor(+$("#hora").max); h++) H.push(h);
  const datos = H.map((h) => { const r = grafo.ruta(origen.nodo, destino.nodo, h, beta); return { h, pc: r ? 100 * r.alSol / Math.max(r.largo, 1) : 0, m: r ? r.alSol : 0 }; });
  const mejor = datos.reduce((a, b) => (b.m < a.m ? b : a));
  const W = 280, Hh = 64, bw = W / datos.length, tope = Math.max(30, ...datos.map((d) => d.pc));
  let barras = "";
  datos.forEach((d, i) => {
    const alto = Math.max(1.5, d.pc / tope * (Hh - 14)), x = i * bw + 2, y = Hh - 12 - alto;
    const actual = Math.abs(d.h - hora) < 0.5, col = d.h === mejor.h ? "#2b6c8c" : actual ? "#1d1b18" : "#c9a36a";
    barras += `<g data-h="${d.h}" style="cursor:pointer"><title>${d.h}:00 · ${Math.round(d.pc)}${T("pct")} ${T("m_sol")}</title>
      <rect x="${i * bw}" y="0" width="${bw}" height="${Hh}" fill="transparent"/>
      <rect x="${x}" y="${y}" width="${bw - 4}" height="${alto}" fill="${col}"/>
      ${d.h % 3 === 0 ? `<text x="${x + (bw - 4) / 2}" y="${Hh - 1}" text-anchor="middle">${d.h}</text>` : ""}</g>`;
  });
  // ¿desde qué hora de la tarde el camino queda casi entero a la sombra?
  let desde = null;
  for (let i = datos.length - 1; i >= 0 && datos[i].pc < 10; i--) if (datos[i].h >= 12) desde = datos[i].h;
  const manana = datos.filter((d) => d.h <= 13).reduce((a, b) => (b.m < a.m ? b : a), datos[0]);
  const txt = desde !== null && desde < H[H.length - 1] ? T("desde_hora", desde, manana.h, Math.round(manana.pc)) : T("mejor_hora", mejor.h, Math.round(mejor.pc));
  return `<div id="perfil" class="perfil"><p class="nota">${txt}</p>
    <svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${T("perfil_aria")}">${barras}</svg></div>`;
}

/* Recorre el día de la hora actual a las 21:00 para ver moverse la sombra. */
let anim = null;
function animar() {
  const b = $("#btn-play");
  if (anim) { clearInterval(anim); anim = null; b.textContent = "▶"; return; }
  b.textContent = "❚❚";
  let h = hora >= +$("#hora").max ? +$("#hora").min : hora;
  anim = setInterval(() => {
    h += 0.25;
    if (h > +$("#hora").max) { clearInterval(anim); anim = null; b.textContent = "▶"; return; }
    ponerHora(h);
  }, 160);
}

function pintarRuta(r, corta) {
  mapa.getSource("ruta").setData({ type: "FeatureCollection", features: r.tramos.map((t) => ({ type: "Feature", properties: { sol: deNoche(hora) ? 0 : t.sol }, geometry: { type: "LineString", coordinates: t.coords } })) });
  const igual = !corta || Math.abs(corta.largo - r.largo) < 1;
  mapa.getSource("ruta-corta").setData(igual ? vacio() : { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: corta.coords } });
}

function encuadrar(coords) {
  const pts = coords || [origen, destino].filter(Boolean).map((p) => [p.lon, p.lat]);
  if (!pts.length) return;
  const b = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
  const movil = innerWidth < 760, panel = $("#panel");
  const abajo = movil && !panel.classList.contains("plegado") ? panel.offsetHeight + 20 : 60;
  mapa.fitBounds(b, { padding: movil ? { top: 70, bottom: Math.min(abajo, innerHeight - 160), left: 30, right: 30 } : { top: 90, bottom: 60, left: 420, right: 60 }, maxZoom: 17, duration: 700 });
}

/* Camino más fresco hasta el refugio abierto (o la fuente) más cercano. */
function irA(tipo) {
  const desde = origen;
  if (!desde) { mostrar("#resultado-ref", `<p>${T("sin_origen")}</p>`); return; }
  const capa = tipo === "refugio" ? refugios.features.filter((f) => f.properties.abierto) : fuentes.features;
  if (!capa.length) { mostrar("#resultado-ref", `<p>${T(tipo === "refugio" ? "sin_refugio" : "sin_resultados")}</p>`); return; }
  const destinos = new Map();
  for (const f of capa) {
    const [lon, lat] = f.geometry.coordinates; const c = grafo.cercano(lon, lat, 250);
    if (c && !destinos.has(c.nodo)) destinos.set(c.nodo, f);
  }
  const r = grafo.ruta(desde.nodo, new Set(destinos.keys()), deNoche(hora) ? 12 : hora, deNoche(hora) ? 1 : beta);
  if (!r) { mostrar("#resultado-ref", `<p>${T("sin_ruta")}</p>`); return; }
  pintarRuta(r, null);
  const f = destinos.get(r.fin), min = Math.max(1, Math.round(r.largo / V / 60)), pc = Math.round(100 * r.alSol / Math.max(r.largo, 1));
  let html = tipo === "refugio" ? `<p>${T("refugio_llegas", esc(f.properties.nombre), min)}</p><p class="nota">${T("horario")}: ${fmtHora(+f.properties.h_ini)} ${T("hasta")} ${fmtHora(+f.properties.h_fin)}${f.properties.direccion ? " · " + esc(f.properties.direccion) : ""}</p>`
    : `<p>${T("fuente_llegas", min)}</p>`;
  html += `<p class="nota"><b>${pc}${T("pct")}</b> ${T("m_sol")} · ${Math.round(r.largo)} m</p>`;
  mostrar("#resultado-ref", html);
  encuadrar(r.coords);
}

/* ---------- interfaz ---------- */
function eventos() {
  $("#hora").addEventListener("input", (e) => ponerHora(+e.target.value));
  $("#btn-ahora").onclick = () => ponerHora(Math.min(+$("#hora").max, Math.max(+$("#hora").min, horaSevilla())));
  document.querySelectorAll("#seg-beta button").forEach((b) => b.onclick = () => {
    document.querySelectorAll("#seg-beta button").forEach((x) => x.classList.toggle("activa", x === b));
    beta = +b.dataset.beta; calcularRuta(); escribirHash();
  });
  document.querySelectorAll("#seg-ritmo button").forEach((b) => {
    b.classList.toggle("activa", +b.dataset.v === V);
    b.onclick = () => {
      document.querySelectorAll("#seg-ritmo button").forEach((x) => x.classList.toggle("activa", x === b));
      V = +b.dataset.v; localStorage.setItem("ritmo", V); calcularRuta();
    };
  });
  $("#btn-play").onclick = animar;
  const vis = (capa, on) => { for (const id of capa) if (mapa.getLayer(id)) mapa.setLayoutProperty(id, "visibility", on ? "visible" : "none"); };
  $("#c-red").onchange = (e) => vis(["red"], e.target.checked);
  $("#c-ref").onchange = (e) => vis(["refugios", "refugios-txt"], e.target.checked);
  $("#c-fue").onchange = (e) => vis(["fuentes"], e.target.checked);
  $("#c-3d").onchange = (e) => {
    vis(["edificios-3d"], e.target.checked);
    mapa.dragRotate[e.target.checked ? "enable" : "disable"]();
    mapa.easeTo({ pitch: e.target.checked ? 55 : 0, bearing: e.target.checked ? -20 : 0, zoom: Math.max(mapa.getZoom(), e.target.checked ? 15.5 : 0), duration: 900 });
  };
  $("#tab-ruta").onclick = () => cambiarModo("ruta");
  $("#tab-refugio").onclick = () => cambiarModo("refugio");
  $("#btn-ir-refugio").onclick = () => irA("refugio");
  $("#btn-ir-fuente").onclick = () => irA("fuente");
  $("#btn-gps").onclick = gps;
  $("#btn-invertir").onclick = () => {
    if (!origen || !destino) return;
    const o = origen, d = destino, to = $("#txt-origen").value; $("#txt-origen").value = $("#txt-destino").value; $("#txt-destino").value = to;
    ponerPunto("origen", d.lon, d.lat, false); ponerPunto("destino", o.lon, o.lat);
  };
  mapa.on("click", (e) => {
    if (mapa.queryRenderedFeatures(e.point, { layers: ["refugios", "fuentes"].filter((l) => mapa.getLayer(l)) }).length) return;
    if (modo === "refugio") { if (ponerPunto("origen", e.lngLat.lng, e.lngLat.lat)) $("#txt-origen").value = coordTxt(e.lngLat.lng, e.lngLat.lat); return; }
    const cual = !origen ? "origen" : !destino ? "destino" : esperando;
    if (ponerPunto(cual, e.lngLat.lng, e.lngLat.lat)) {
      $("#txt-" + cual).value = coordTxt(e.lngLat.lng, e.lngLat.lat);
      esperando = cual === "origen" ? "destino" : "origen";
    }
  });
  ["origen", "destino"].forEach((cual) => {
    const inp = $("#txt-" + cual);
    inp.addEventListener("focus", () => esperando = cual);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); buscar(cual, inp.value); } });
    inp.addEventListener("search", () => inp.value && buscar(cual, inp.value));
  });
  $("#btn-info").onclick = () => $("#info").showModal();
  $("#btn-idioma").onclick = () => { idioma = idioma === "es" ? "en" : "es"; localStorage.setItem("idioma", idioma); aplicarIdioma(); ponerHora(hora); };
  $("#asa").onclick = () => $("#panel").classList.toggle("plegado");
}

function cambiarModo(m) {
  modo = m;
  $("#tab-ruta").classList.toggle("activa", m === "ruta"); $("#tab-ruta").setAttribute("aria-selected", m === "ruta");
  $("#tab-refugio").classList.toggle("activa", m === "refugio"); $("#tab-refugio").setAttribute("aria-selected", m === "refugio");
  $("#modo-ruta").hidden = m !== "ruta"; $("#modo-refugio").hidden = m !== "refugio";
  if (marcas.destino) marcas.destino.getElement().style.display = m === "ruta" ? "" : "none";
  mapa.getSource("ruta").setData(vacio()); mapa.getSource("ruta-corta").setData(vacio());
  if (m === "ruta") calcularRuta();
  ayuda();
}

function ayuda() {
  if (modo !== "ruta") return;
  if (!origen) aviso(T("toca_origen"), true);
  else if (!destino) aviso(T("toca_destino"), true);
  else aviso("");
}
function aviso(txt, suave = false) {
  const a = $("#aviso"); a.hidden = !txt; a.innerHTML = txt; a.classList.toggle("suave", suave);
}
function mostrar(sel, html) { const el = $(sel); el.innerHTML = html; el.hidden = false; $("#panel").classList.remove("plegado"); }
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function gps() {
  if (!navigator.geolocation) return aviso(T("gps_error"));
  navigator.geolocation.getCurrentPosition((p) => {
    const { longitude: lon, latitude: lat } = p.coords;
    if (ponerPunto("origen", lon, lat)) {
      $("#txt-origen").value = T("mi_ubicacion"); esperando = "destino";
      destino ? encuadrar() : mapa.flyTo({ center: [lon, lat], zoom: 16 });
    }
  }, () => aviso(T("gps_error")), { enableHighAccuracy: true, timeout: 10000 });
}

async function buscar(cual, q) {
  q = q.trim(); if (q.length < 3) return;
  const ul = $("#sugerencias"); ul.hidden = false; ul.innerHTML = `<li class="nota">${T("buscando")}</li>`;
  try {
    const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q, format: "jsonv2", limit: 5, viewbox: "-6.05,37.45,-5.88,37.30", bounded: 1, "accept-language": idioma });
    const res = await fetch(url).then((r) => r.json());
    if (!res.length) { ul.innerHTML = `<li class="nota">${T("sin_resultados")}</li>`; return; }
    ul.innerHTML = "";
    for (const r of res) {
      const li = document.createElement("li"); li.tabIndex = 0;
      const partes = r.display_name.split(", "); li.innerHTML = `<b>${esc(partes[0])}</b> ${esc(partes.slice(1, 3).join(", "))}`;
      li.onclick = li.onkeydown = (e) => {
        if (e.type === "keydown" && e.key !== "Enter") return;
        ul.hidden = true; $("#txt-" + cual).value = partes[0];
        if (ponerPunto(cual, +r.lon, +r.lat)) { esperando = cual === "origen" ? "destino" : "origen"; origen && destino ? encuadrar() : mapa.flyTo({ center: [+r.lon, +r.lat], zoom: 16 }); }
      };
      ul.appendChild(li);
    }
  } catch { ul.innerHTML = `<li class="nota">${T("sin_resultados")}</li>`; }
}

function botonIr(popup, coords) {
  const b = document.createElement("button"); b.className = "txt peque ir"; b.textContent = T("ir_aqui");
  b.onclick = () => {
    popup.remove(); cambiarModo("ruta");
    if (ponerPunto("destino", coords[0], coords[1])) { $("#txt-destino").value = coordTxt(coords[0], coords[1]); esperando = "origen"; origen ? encuadrar() : ayuda(); }
  };
  popup.getElement().querySelector(".maplibregl-popup-content").appendChild(b);
}
function popupFuente(f) {
  const p = new maplibregl.Popup({ offset: 8, maxWidth: "240px" }).setLngLat(f.geometry.coordinates)
    .setHTML(`<b>${T("fuente_titulo")}</b>${f.properties.nombre ? "<br>" + esc(f.properties.nombre) : ""}<br><small>OpenStreetMap</small><br>`).addTo(mapa);
  botonIr(p, f.geometry.coordinates);
}
function popupRefugio(f) {
  const p = f.properties, ab = abierto(p, hora);
  const pop = new maplibregl.Popup({ offset: 10, maxWidth: "260px" }).setLngLat(f.geometry.coordinates)
    .setHTML(`<b>${esc(p.nombre)}</b><br><span class="${ab ? "ok" : "no"}">${T(ab ? "abierto" : "cerrado")}</span> · ${T("horario")} ${fmtHora(+p.h_ini)}–${fmtHora(+p.h_fin)}${p.dias && p.dias !== "L-D" ? " (" + esc(p.dias) + ")" : ""}${p.tipo ? "<br><small>" + esc(p.tipo) + "</small>" : ""}${p.direccion ? "<br><small>" + esc(p.direccion) + "</small>" : ""}${p.observaciones ? "<br><small><i>" + esc(p.observaciones) + "</i></small>" : ""}<br>`)
    .addTo(mapa);
  botonIr(pop, f.geometry.coordinates);
}

/* Tiempo actual en Sevilla (Open-Meteo, sin clave). */
async function tiempo() {
  try {
    const u = "https://api.open-meteo.com/v1/forecast?latitude=37.389&longitude=-5.984&current=temperature_2m,apparent_temperature,uv_index&daily=temperature_2m_max&forecast_days=1&timezone=Europe%2FMadrid";
    const j = await fetch(u).then((r) => r.json()), c = j.current, max = j.daily?.temperature_2m_max?.[0];
    const el = $("#tiempo"), t = Math.round(c.temperature_2m), st = c.apparent_temperature != null ? Math.round(c.apparent_temperature) : null;
    el.textContent = T("ahora_tiempo", t, max != null ? Math.round(max) : null, c.uv_index != null ? Math.round(c.uv_index) : null);
    el.title = st != null ? T("sensacion", st) : "";
    el.hidden = false;
    const caliente = (max ?? t) >= 38;
    el.classList.toggle("calor", caliente);
    $("#calor").hidden = !caliente; if (caliente) $("#calor").innerHTML = T("calor_hoy", Math.round(max ?? t));
  } catch { /* sin conexión: no se muestra */ }
}

/* ---------- enlace compartible ---------- */
function escribirHash() {
  const p = new URLSearchParams();
  if (origen) p.set("o", `${origen.lon.toFixed(5)},${origen.lat.toFixed(5)}`);
  if (destino) p.set("d", `${destino.lon.toFixed(5)},${destino.lat.toFixed(5)}`);
  p.set("h", hora); p.set("b", beta); if (idioma === "en") p.set("l", "en");
  history.replaceState(null, "", "#" + p.toString());
}
function leerHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const pt = (s) => { const [lon, lat] = (s || "").split(",").map(Number); return isFinite(lon) && isFinite(lat) && s ? { lon, lat } : null; };
  origen = pt(p.get("o")); destino = pt(p.get("d"));
  if (p.get("h") && isFinite(+p.get("h"))) { hora = +p.get("h"); leerHash.hayHora = true; }
  if (p.get("b") && isFinite(+p.get("b"))) {
    beta = +p.get("b");
    document.querySelectorAll("#seg-beta button").forEach((x) => x.classList.toggle("activa", +x.dataset.beta === beta));
  }
}
async function compartir() {
  escribirHash();
  try { if (navigator.share && innerWidth < 760) await navigator.share({ title: document.title, url: location.href }); else { await navigator.clipboard.writeText(location.href); $("#btn-compartir").textContent = T("copiado"); } } catch { /* cancelado */ }
}

/* ---------- idioma ---------- */
function aplicarIdioma() {
  document.documentElement.lang = idioma;
  document.title = idioma === "en" ? "Seville in the shade" : "Sevilla a la sombra";
  document.querySelectorAll("[data-i18n]").forEach((el) => el.textContent = T(el.dataset.i18n));
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => el.placeholder = T(el.dataset.i18nPh));
  document.querySelectorAll("[data-i18n-title]").forEach((el) => { el.title = T(el.dataset.i18nTitle); el.setAttribute("aria-label", el.title); });
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => el.setAttribute("aria-label", T(el.dataset.i18nAria)));
  $("h1").innerHTML = idioma === "en" ? "Seville <i>in the</i> shade" : "Sevilla <i>a la</i> sombra";
  $("#btn-idioma").textContent = idioma === "en" ? "ES" : "EN";
  $("#btn-idioma").setAttribute("aria-label", idioma === "en" ? "Español" : "English");
  $("#info .es").hidden = idioma !== "es"; $("#info .en").hidden = idioma !== "en";
  if (grafo) { if (modo === "ruta") calcularRuta(); ayuda(); tiempo(); etiquetasMapa(); }
}

if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
iniciar().catch((e) => { console.error(e); $("#cargando div span").textContent = "Error: " + e.message; });
})();
