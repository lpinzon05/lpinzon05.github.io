# Paso 2: pasa las capas de refugios climáticos del proyecto de isócronas a data/refugios.csv,
# un fichero de texto que cualquiera puede corregir en GitHub (nombre, horario, días...).
# Uso: python 02_exportar_refugios.py refugios_actuales.gpkg   (solo refugios existentes, no propuestas)
import sys, os
import pandas as pd
import geopandas as gpd

SALIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "refugios.csv")
filas = []
for ruta in sys.argv[1:]:
    g = gpd.read_file(ruta).to_crs(4326)
    g["geometry"] = g.geometry.representative_point()
    pab = "pabellon" in os.path.basename(ruta).lower()
    for _, r in g.iterrows():
        get = lambda c, d="": d if c not in r or pd.isna(r[c]) else r[c]
        filas.append({
            "nombre": get("nombre"),
            "tipo": "Pabellón del plan de calor" if pab else get("tipologia", "Refugio climático"),
            "direccion": get("direccion"),
            "h_ini": float(get("h_ini", 9)), "h_fin": float(get("h_fin", 21)),
            "dias": get("dias", "L-D"),
            "lon": round(r.geometry.x, 6), "lat": round(r.geometry.y, 6),
            "observaciones": get("observ"),
            "fuente": get("fuente", "Ayuntamiento de Sevilla, red de refugios climáticos"),
        })
pd.DataFrame(filas).to_csv(SALIDA, index=False, encoding="utf-8")
print(f"{len(filas)} refugios -> {SALIDA}")
