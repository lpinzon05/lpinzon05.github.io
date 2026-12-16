# Actualización periódica (la ejecuta GitHub Actions cada lunes, o a mano):
#  1. Fuentes de agua potable de Sevilla desde OpenStreetMap (Overpass API) -> data/fuentes.geojson
#  2. data/refugios.csv (editable a mano) -> data/refugios.geojson, comprobando coordenadas y horarios
#  3. data/actualizado.json con la fecha y los recuentos
# Solo usa la biblioteca estándar de Python.
import csv, json, os, sys, datetime, urllib.request, urllib.parse

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
BBOX = (37.30, -6.05, 37.45, -5.88)          # sur, oeste, norte, este (término de Sevilla)
OVERPASS = os.environ.get("OVERPASS_URL", "https://overpass-api.de/api/interpreter")

def fuentes():
    q = f"""[out:json][timeout:90];
    area["name"="Sevilla"]["admin_level"="8"]->.s;
    (node["amenity"="drinking_water"](area.s);
     node["man_made"="water_tap"]["drinking_water"="yes"](area.s););
    out body;"""
    req = urllib.request.Request(OVERPASS, data=urllib.parse.urlencode({"data": q}).encode(),
                                 headers={"User-Agent": "sevilla-a-la-sombra/1.0 (visor de datos abiertos)"})
    with urllib.request.urlopen(req, timeout=180) as r:
        els = json.load(r)["elements"]
    feats = []
    for e in els:
        t = e.get("tags", {})
        if t.get("access") in ("private", "no") or t.get("disused") == "yes":
            continue
        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(e["lon"], 6), round(e["lat"], 6)]},
                      "properties": {"osm": e["id"], "nombre": t.get("name", "")}})
    if len(feats) < 50:
        raise RuntimeError(f"Solo {len(feats)} fuentes: no sobrescribo el fichero anterior")
    return feats

def refugios():
    feats, errores = [], []
    with open(os.path.join(DATA, "refugios.csv"), encoding="utf-8") as fh:
        for i, r in enumerate(csv.DictReader(fh), start=2):
            try:
                lon, lat = float(r["lon"]), float(r["lat"])
                h0, h1 = float(r["h_ini"]), float(r["h_fin"])
                if not (BBOX[1] <= lon <= BBOX[3] and BBOX[0] <= lat <= BBOX[2]):
                    raise ValueError("fuera de Sevilla")
                if not 0 <= h0 < h1 <= 24:
                    raise ValueError("horario imposible")
            except (ValueError, KeyError) as e:
                errores.append(f"línea {i} ({r.get('nombre', '?')}): {e}"); continue
            feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [lon, lat]},
                          "properties": {"nombre": r["nombre"], "tipo": r.get("tipo", ""), "direccion": r.get("direccion", ""),
                                         "h_ini": h0, "h_fin": h1, "dias": r.get("dias", "L-D"), "observaciones": r.get("observaciones", ""),
                                         "fuente": r.get("fuente", "")}})
    if errores:
        print("Refugios con errores (se omiten):\n  " + "\n  ".join(errores))
    return feats

def guardar(nombre, feats):
    with open(os.path.join(DATA, nombre), "w", encoding="utf-8") as fh:
        json.dump({"type": "FeatureCollection", "features": feats}, fh, ensure_ascii=False, separators=(",", ":"))

if __name__ == "__main__":
    estado = {"fecha": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")}
    ref = refugios(); guardar("refugios.geojson", ref); estado["refugios"] = len(ref)
    try:
        fu = fuentes(); guardar("fuentes.geojson", fu); estado["fuentes"] = len(fu)
    except Exception as e:                      # sin red o Overpass caído: se mantiene el fichero anterior
        print("Fuentes no actualizadas:", e, file=sys.stderr)
        try:
            with open(os.path.join(DATA, "actualizado.json"), encoding="utf-8") as fh:
                estado["fuentes"] = json.load(fh).get("fuentes")
        except FileNotFoundError:
            pass
    with open(os.path.join(DATA, "actualizado.json"), "w", encoding="utf-8") as fh:
        json.dump(estado, fh, ensure_ascii=False)
    print(estado)
