/* Red peatonal con sombra por hora y búsqueda de rutas (A* y Dijkstra a varios destinos).
   Lee data/red.bin según la descripción de data/red.json (ver scripts/01_exportar_red.py). */
"use strict";

class Grafo {
  constructor(meta, buf) {
    const P = meta.partes, arr = (k, T) => new T(buf, P[k].offset, P[k].n);
    this.meta = meta;
    this.horas = meta.horas;
    const nod = arr("nodos", Int32Array);
    this.nN = meta.n_nodos; this.nE = meta.n_tramos;
    this.lon = new Float64Array(this.nN); this.lat = new Float64Array(this.nN);
    for (let i = 0; i < this.nN; i++) { this.lon[i] = nod[2 * i] / 1e6; this.lat[i] = nod[2 * i + 1] / 1e6; }
    this.a = arr("a", Uint32Array); this.b = arr("b", Uint32Array);
    this.largo = arr("largo", Float32Array);
    this.goff = arr("goff", Uint32Array); this.coords = arr("coords", Int32Array);
    this.solRaw = arr("sol", Uint8Array);
    // adyacencia compacta (CSR)
    const grado = new Uint32Array(this.nN + 1);
    for (let e = 0; e < this.nE; e++) { grado[this.a[e] + 1]++; grado[this.b[e] + 1]++; }
    for (let i = 0; i < this.nN; i++) grado[i + 1] += grado[i];
    this.adjOff = grado; this.adjE = new Uint32Array(2 * this.nE);
    const pos = grado.slice(0, this.nN);
    for (let e = 0; e < this.nE; e++) { this.adjE[pos[this.a[e]]++] = e; this.adjE[pos[this.b[e]]++] = e; }
    // escala local metros/grado
    const lat0 = (meta.bbox[1] + meta.bbox[3]) / 2 * Math.PI / 180;
    this.mx = 111320 * Math.cos(lat0); this.my = 110540;
    this._componentePrincipal();
    this._indice();
    // memoria de trabajo reutilizable
    this.g = new Float64Array(this.nN).fill(Infinity);
    this.prev = new Int32Array(this.nN).fill(-1);
    this.cerrado = new Uint8Array(this.nN);
    this.tocados = [];
    this._solCache = new Map();
  }

  /* Solo se enganchan puntos a la parte conectada más grande de la red (evita islas sueltas). */
  _componentePrincipal() {
    const comp = new Int32Array(this.nN).fill(-1), pila = [];
    let mejor = -1, tamMejor = 0, c = 0;
    for (let s = 0; s < this.nN; s++) {
      if (comp[s] >= 0) continue;
      let tam = 0; comp[s] = c; pila.push(s);
      while (pila.length) {
        const u = pila.pop(); tam++;
        for (let k = this.adjOff[u]; k < this.adjOff[u + 1]; k++) {
          const e = this.adjE[k], v = this.a[e] === u ? this.b[e] : this.a[e];
          if (comp[v] < 0) { comp[v] = c; pila.push(v); }
        }
      }
      if (tam > tamMejor) { tamMejor = tam; mejor = c; }
      c++;
    }
    this.principal = new Uint8Array(this.nN);
    for (let i = 0; i < this.nN; i++) this.principal[i] = comp[i] === mejor ? 1 : 0;
  }

  _indice() {
    this.celda = 0.002; const m = new Map();
    for (let i = 0; i < this.nN; i++) {
      if (!this.principal[i]) continue;
      const k = Math.floor(this.lon[i] / this.celda) + "," + Math.floor(this.lat[i] / this.celda);
      let l = m.get(k); if (!l) m.set(k, l = []); l.push(i);
    }
    this.rejilla = m;
  }

  dist(lon1, lat1, lon2, lat2) {
    const dx = (lon1 - lon2) * this.mx, dy = (lat1 - lat2) * this.my;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /* Nodo de la red más cercano a un punto (null si está a más de maxM metros). */
  cercano(lon, lat, maxM = 400) {
    const cx = Math.floor(lon / this.celda), cy = Math.floor(lat / this.celda);
    let mejor = null, dm = Infinity;
    for (let r = 0; r <= 3; r++) {
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const l = this.rejilla.get((cx + dx) + "," + (cy + dy)); if (!l) continue;
        for (const i of l) { const d = this.dist(lon, lat, this.lon[i], this.lat[i]); if (d < dm) { dm = d; mejor = i; } }
      }
      if (mejor !== null && dm < r * this.celda * this.my) break;
    }
    return mejor !== null && dm <= maxM ? { nodo: mejor, d: dm } : null;
  }

  /* Fracción al sol (0-1) de cada tramo a una hora decimal, interpolando entre horas calculadas. */
  sol(h) {
    const clave = Math.round(h * 4) / 4;
    if (this._solCache.has(clave)) return this._solCache.get(clave);
    const H = this.horas, nH = H.length, out = new Float32Array(this.nE);
    let i0 = 0, i1 = 0, w = 0;
    if (clave <= H[0]) { i0 = i1 = 0; }
    else if (clave >= H[nH - 1]) { i0 = i1 = nH - 1; }
    else { while (H[i1] < clave) i1++; i0 = i1 - 1; w = (clave - H[i0]) / (H[i1] - H[i0]); }
    const R = this.solRaw;
    for (let e = 0; e < this.nE; e++) {
      let v0 = R[e * nH + i0], v1 = R[e * nH + i1];
      if (v0 === 255) v0 = v1; if (v1 === 255) v1 = v0;
      out[e] = v0 === 255 ? 0.5 : ((1 - w) * v0 + w * v1) / 100;
    }
    if (this._solCache.size > 12) this._solCache.clear();
    this._solCache.set(clave, out);
    return out;
  }

  _reiniciar() {
    for (const i of this.tocados) { this.g[i] = Infinity; this.prev[i] = -1; this.cerrado[i] = 0; }
    this.tocados.length = 0;
  }

  /* Búsqueda de coste mínimo. destinos: Set de nodos; con uno solo se usa la heurística de A*. */
  _buscar(origen, destinos, sol, beta) {
    this._reiniciar();
    const unico = destinos.size === 1 ? [...destinos][0] : -1;
    const tl = unico >= 0 ? this.lon[unico] : 0, ta = unico >= 0 ? this.lat[unico] : 0;
    const h = unico >= 0 ? (i) => this.dist(this.lon[i], this.lat[i], tl, ta) : () => 0;
    const heap = new Monticulo();
    this.g[origen] = 0; this.tocados.push(origen); heap.push(h(origen), origen);
    const k1 = beta - 1;
    while (heap.n) {
      const u = heap.pop();
      if (this.cerrado[u]) continue;
      this.cerrado[u] = 1;
      if (destinos.has(u)) return u;
      const gu = this.g[u];
      for (let k = this.adjOff[u]; k < this.adjOff[u + 1]; k++) {
        const e = this.adjE[k], v = this.a[e] === u ? this.b[e] : this.a[e];
        if (this.cerrado[v]) continue;
        const c = gu + this.largo[e] * (1 + k1 * sol[e]);
        if (c < this.g[v]) {
          if (this.g[v] === Infinity) this.tocados.push(v);
          this.g[v] = c; this.prev[v] = e; heap.push(c + h(v), v);
        }
      }
    }
    return -1;
  }

  /* Devuelve {coords, largo, alSol, tramos:[{coords, sol}]} o null. */
  ruta(origen, destinos, h, beta) {
    if (!(destinos instanceof Set)) destinos = new Set([destinos]);
    const sol = this.sol(h);
    const fin = this._buscar(origen, destinos, sol, beta);
    if (fin < 0) return null;
    const edges = []; let v = fin;
    while (v !== origen) { const e = this.prev[v]; edges.push([e, v]); v = this.a[e] === v ? this.b[e] : this.a[e]; }
    edges.reverse();
    let largo = 0, alSol = 0; const coords = [], tramos = [];
    for (const [e, hacia] of edges) {
      const pts = [];
      for (let j = this.goff[e]; j < this.goff[e + 1]; j++) pts.push([this.coords[2 * j] / 1e6, this.coords[2 * j + 1] / 1e6]);
      if (this.b[e] !== hacia) pts.reverse();
      for (const p of pts) { const q = coords[coords.length - 1]; if (!q || q[0] !== p[0] || q[1] !== p[1]) coords.push(p); }
      largo += this.largo[e]; alSol += this.largo[e] * sol[e];
      tramos.push({ coords: pts, sol: sol[e] });
    }
    return { fin, coords, largo, alSol, tramos };
  }

  /* Media de acera al sol (ponderada por longitud) a una hora. */
  solMedio(h) {
    const s = this.sol(h); let t = 0, ls = 0;
    for (let e = 0; e < this.nE; e++) { t += this.largo[e]; ls += this.largo[e] * s[e]; }
    return { total: t, alSol: ls };
  }

  /* GeoJSON de la red para pintar, con la fracción al sol de cada hora calculada (s9, s11...). */
  geojson() {
    const feats = new Array(this.nE), H = this.horas, nH = H.length;
    for (let e = 0; e < this.nE; e++) {
      const c = [];
      for (let j = this.goff[e]; j < this.goff[e + 1]; j++) c.push([this.coords[2 * j] / 1e6, this.coords[2 * j + 1] / 1e6]);
      const p = {};
      for (let i = 0; i < nH; i++) { const v = this.solRaw[e * nH + i]; p["s" + H[i]] = v === 255 ? 50 : v; }
      feats[e] = { type: "Feature", geometry: { type: "LineString", coordinates: c }, properties: p };
    }
    return { type: "FeatureCollection", features: feats };
  }
}

/* Montículo binario de mínimos (prioridad, nodo). */
class Monticulo {
  constructor() { this.p = new Float64Array(1024); this.v = new Int32Array(1024); this.n = 0; }
  push(p, v) {
    if (this.n === this.p.length) {
      const p2 = new Float64Array(this.n * 2), v2 = new Int32Array(this.n * 2);
      p2.set(this.p); v2.set(this.v); this.p = p2; this.v = v2;
    }
    let i = this.n++;
    while (i > 0) { const j = (i - 1) >> 1; if (this.p[j] <= p) break; this.p[i] = this.p[j]; this.v[i] = this.v[j]; i = j; }
    this.p[i] = p; this.v[i] = v;
  }
  pop() {
    const top = this.v[0], p = this.p[--this.n], v = this.v[this.n];
    let i = 0;
    for (;;) {
      let j = 2 * i + 1; if (j >= this.n) break;
      if (j + 1 < this.n && this.p[j + 1] < this.p[j]) j++;
      if (this.p[j] >= p) break;
      this.p[i] = this.p[j]; this.v[i] = this.v[j]; i = j;
    }
    this.p[i] = p; this.v[i] = v;
    return top;
  }
}
