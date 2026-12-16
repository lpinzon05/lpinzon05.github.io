# Paso 1: exporta la red peatonal con su fracción de acera al sol por hora a un binario compacto para la web.
# Entrada: red_termica.gpkg (capa "red"; campos id_red y f_sol_HH, sombra LiDAR del 15 de julio,
#          ver el proyecto refugios-climaticos de github.com/lpinzon05/sig-scripts).
# Salida:  data/red.bin + data/red.json (descripción del binario, que lee js/grafo.js).
# Uso:     python 01_exportar_red.py RUTA/red_termica.gpkg        (pip install geopandas numpy)
import sys, os, json, re, datetime
import numpy as np
import geopandas as gpd

ENTRADA = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.environ.get("SIG_RAIZ", r"C:\SIGs"), "INPUT", "REFUGIOS", "red_termica.gpkg")
SALIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
TOL = 1.0          # m, simplificación del dibujo de cada tramo (la longitud del coste es la original)

red = gpd.read_file(ENTRADA, layer="red").explode(index_parts=False)
red = red[red.geometry.notna() & ~red.geometry.is_empty]
horas = sorted(int(m.group(1)) for c in red.columns if (m := re.fullmatch(r"f_sol_(\d{1,2})", c)))
if not horas:
    sys.exit(f"No hay campos f_sol_HH en {ENTRADA}")
print("horas con sombra:", horas)

# nodos: extremos de cada tramo, redondeados a 0,1 m (mismo criterio que el cálculo de isócronas)
ini = np.array([g.coords[0][:2] for g in red.geometry]); fin = np.array([g.coords[-1][:2] for g in red.geometry])
claves = np.round(np.vstack([ini, fin]), 1)
uniq, inv = np.unique(claves, axis=0, return_inverse=True)
inv = inv.ravel(); n = len(red)
a, b = inv[:n], inv[n:]
ok = a != b
red, a, b = red[ok], a[ok], b[ok]
largo = red.geometry.length.to_numpy()

sol = np.stack([red[f"f_sol_{h:02d}"].to_numpy(dtype=float) for h in horas], axis=1)
sol = np.where(np.isnan(sol), 255, np.round(np.clip(sol, 0, 1) * 100)).astype("u1")

dib = gpd.GeoSeries(red.geometry.simplify(TOL), crs=red.crs).to_crs(4326)
goff, coords = [0], []
for g in dib:
    c = np.asarray(g.coords)[:, :2]; coords.append(c); goff.append(goff[-1] + len(c))
coords = np.round(np.vstack(coords) * 1e6).astype("<i4")
nod = gpd.GeoSeries(gpd.points_from_xy(uniq[:, 0], uniq[:, 1]), crs=red.crs).to_crs(4326)
lonlat = np.column_stack([nod.x, nod.y])

partes = [
    ("nodos", np.round(lonlat * 1e6).astype("<i4").ravel()),
    ("a", a.astype("<u4")), ("b", b.astype("<u4")),
    ("largo", largo.astype("<f4")),
    ("goff", np.array(goff, "<u4")),
    ("coords", coords.ravel()),
    ("sol", sol.ravel()),            # 0-100 % de acera al sol; 255 = sin dato
]
os.makedirs(SALIDA, exist_ok=True)
off, desc = 0, {}
with open(os.path.join(SALIDA, "red.bin"), "wb") as fh:
    for nombre, arr in partes:
        bts = arr.tobytes(); desc[nombre] = {"offset": off, "n": int(arr.size), "tipo": arr.dtype.str}
        fh.write(bts); off += len(bts)
meta = {"horas": horas, "fecha_sombra": "2026-07-15", "n_nodos": len(uniq), "n_tramos": int(len(red)),
        "km": round(float(largo.sum()) / 1000, 1),
        "bbox": [float(lonlat[:, 0].min()), float(lonlat[:, 1].min()), float(lonlat[:, 0].max()), float(lonlat[:, 1].max())],
        "partes": desc, "generado": datetime.date.today().isoformat()}
with open(os.path.join(SALIDA, "red.json"), "w", encoding="utf-8") as fh:
    json.dump(meta, fh, ensure_ascii=False, indent=1)
print(f"{len(uniq)} nodos, {len(red)} tramos, {len(coords)} vértices, {meta['km']} km, {off / 1e6:.1f} MB")
