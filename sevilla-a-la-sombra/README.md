# Sevilla a la sombra

**Rutas a pie por la acera que da sombra, hora a hora, con los refugios climáticos abiertos y las fuentes de agua.**

👉 **Visor: https://lpinzon05.github.io/sevilla-a-la-sombra/**

![Captura del visor](img/captura.jpg)

*[English below](#seville-in-the-shade)*

En verano, en Sevilla, ir por la sombra no es un capricho: a 40 °C, unos minutos al sol cuentan, sobre todo para personas mayores, niños o quien trabaja en la calle. Los navegadores habituales buscan el camino más corto y tratan igual una acera al sol que una a la sombra. Este visor:

- calcula la **ruta más fresca** entre dos puntos a la hora que elijas, y la compara con la más corta: cuántos metros de sol te ahorras y cuántos minutos te cuesta;
- te lleva por la sombra al **refugio climático abierto** o a la **fuente** más cercana;
- pinta la sombra de **todas las aceras de Sevilla** (1.582 km de red peatonal) a cada hora, de 9:00 a 21:00;
- te dice **a qué hora conviene salir**: el sol de tu camino a cada hora, de 9 a 21;
- anima el día para ver cómo se mueve la sombra, y levanta los **edificios en 3D**;
- avisa si hoy se esperan 38 °C o más (previsión de Open-Meteo) y adapta el tiempo a un **ritmo tranquilo** (3,2 km/h) para personas mayores;
- funciona en el móvil, en español e inglés, **sin conexión** (se instala como app) y cada ruta se puede compartir con un enlace.

## Cómo funciona

| Paso | Qué se hace |
|---|---|
| Sombra | Trazado de rayos del sol del 15 de julio, hora a hora (9 a 21 h), sobre el modelo digital de superficies **LiDAR del PNOA** de 2020 a 2 m, calibrado; en el centro, LiDAR de 2024 a 0,5 m. Incluye edificios y arbolado. |
| Aceras | Bordillos de la cartografía 1:500 de la Gerencia de Urbanismo; cada tramo de la red peatonal recibe la **fracción de su acera al sol** a cada hora. |
| Ruta | A* en el navegador con coste `longitud × (1 + (β − 1) × fracción al sol)` (Melnikov et al., 2022). β = 1 es la ruta más corta; «Algo», «Bastante» y «Mucho» son β = 1,5, 3 y 6. Entre horas calculadas se interpola. |
| Refugios y fuentes | Dijkstra hacia todos los destinos a la vez: el primero al que se llega es el más fresco. |

Todo se calcula **en tu navegador**: no hay servidor ni se guarda tu ubicación. La sombra y el método vienen de mi práctica [Isócronas térmicas: refugios climáticos y población mayor](https://github.com/lpinzon05/sig-scripts/tree/main/refugios-climaticos).

**Límites.** La sombra es la de un día de pleno verano (en primavera y otoño hay más). No aparecen toldos, soportales ni árboles plantados después del vuelo LiDAR. Los horarios de los refugios pueden cambiar.

## Datos y actualización

| Fichero | Contenido | Se actualiza |
|---|---|---|
| `data/red.bin`, `data/red.json` | Red peatonal con % de acera al sol por hora | Al recalcular la sombra (`scripts/01_exportar_red.py`) |
| `data/refugios.csv` → `refugios.geojson` | 7 refugios climáticos actuales, con horario y días | A mano, editando el CSV en GitHub |
| `data/fuentes.geojson` | Fuentes de agua potable (OpenStreetMap) | Cada lunes, automáticamente |

`scripts/actualizar.py` lo ejecuta **GitHub Actions** cada lunes (y cada vez que se edita `refugios.csv`): descarga las fuentes de OpenStreetMap con la API Overpass, comprueba el CSV de refugios (coordenadas dentro de Sevilla, horarios posibles) y regenera los GeoJSON. Si Overpass falla, se conservan los datos anteriores.

¿Un refugio ha cambiado de horario o falta una fuente? Edita `data/refugios.csv` o añade la fuente en [OpenStreetMap](https://www.openstreetmap.org) (`amenity=drinking_water`) y aparecerá el lunes siguiente.

```
index.html, css/, js/            visor (MapLibre GL, sin dependencias de compilación)
sw.js, manifest.webmanifest      app instalable que funciona sin conexión
js/grafo.js                      lectura del binario, A* y Dijkstra a varios destinos
scripts/01_exportar_red.py       red_termica.gpkg -> data/red.bin (geopandas + numpy)
scripts/02_exportar_refugios.py  capa de refugios -> data/refugios.csv
scripts/actualizar.py            fuentes OSM + refugios -> GeoJSON (solo biblioteca estándar)
```

Para probarlo en local: `python -m http.server` en la carpeta y abrir `http://localhost:8000`.

**Fuentes.** LiDAR: © Instituto Geográfico Nacional, CNIG (CC BY 4.0) · Cartografía 1:500: Gerencia de Urbanismo y Medio Ambiente de Sevilla · Refugios: Ayuntamiento de Sevilla · Fuentes: © colaboradores de OpenStreetMap (ODbL) · Mapa base: OpenFreeMap / © OpenStreetMap · Tiempo: Open-Meteo · Búsqueda: Nominatim.

Hecho por **Laura Pinzón Peña**, estudiante de Geografía en la Universidad de Sevilla · [Portfolio](https://lpinzon05.github.io/) · Código bajo licencia MIT; los datos, bajo la licencia de su fuente.

---

# Seville in the shade

**Walking routes on the shady side of the street, hour by hour, with open cooling centres and drinking fountains.**

👉 **Map: https://lpinzon05.github.io/sevilla-a-la-sombra/#l=en**

In a Seville summer, walking in the shade is not a whim: at 40 °C a few minutes in the sun matter, especially for older people, children and outdoor workers. Usual navigation apps look for the shortest path and treat a sunny pavement like a shady one. This map:

- finds the **coolest walking route** between two points at the time you choose and compares it with the shortest one: how many metres of sun you avoid and how many minutes it costs;
- guides you through the shade to the nearest **open cooling centre** or **drinking fountain**;
- shows the shade of **every pavement in Seville** for each hour from 9:00 to 21:00;
- tells you **the best time to leave**: the sun on your walk at every hour from 9:00 to 21:00;
- plays the day so you can watch the shade move, and raises the **buildings in 3D**;
- warns when 38 °C or more is forecast today (Open-Meteo) and adjusts times to an **easy pace** (3.2 km/h) for older people;
- works on mobile, in Spanish and English, **offline** (installable as an app), and every route can be shared as a link.

**How it works.** Sun rays for 15 July were ray-traced hour by hour over Spain's national **PNOA LiDAR** surface model (2020, 2 m, calibrated; 2024 LiDAR at 0.5 m in the centre), covering 1,582 km of walking network. Kerbs from the city's 1:500 map give each pavement segment its **sunlit fraction** per hour. Routing runs in the browser (A*) with cost `length × (1 + (β − 1) × sunlit fraction)` (Melnikov et al., 2022); "Some", "Quite" and "A lot" mean β = 1.5, 3 and 6. Nothing is sent to a server and your location is not stored.

**Updates.** A GitHub Actions workflow runs `scripts/actualizar.py` every Monday: it downloads drinking fountains from OpenStreetMap (Overpass API), validates the cooling-centre list (`data/refugios.csv`, editable by hand) and rebuilds the GeoJSON files.

**Limits.** Shade is for a midsummer day; awnings, arcades and trees planted after the LiDAR flight are missing; opening hours may change.

Made by **Laura Pinzón Peña**, Geography student at the University of Seville · [Portfolio](https://lpinzon05.github.io/#en) · Code under the MIT licence; data under each source's licence.
