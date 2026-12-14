"""Imagen de comprobación sin navegador (nodo DATOS, 2 dic 2026): Asia oriental en 1950 y hoy, sobre el relieve real.

Lee lo que ya está en DIR_MUNDO (teselas terrarium + historia/1950.geojson + vectores/paises.geojson) y dibuja dos
paneles en Mercator con sombreado del relieve, batimetría, fronteras y los polígonos de la prueba de verdad rotulados.
Uso (Python del venv de herramientas, aislado):
  ~/.local/share/arbrain/mundo/.herramientas/venv/bin/python -I arbrain/scripts/mundo/comprobacion.py <salida.png>
  … comprobacion.py --mundo <salida.png>     # planisferios de control de varios años
  … comprobacion.py --correcciones <carpeta> [corea vietnam petsamo kinmen]   # ronda 2: una región en varios años
"""
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

DIR = os.environ.get('ARBRAIN_MUNDO_DIR') or os.path.expanduser('~/.local/share/arbrain/mundo')
LON0, LON1, LAT0, LAT1 = 96.0, 146.0, 4.0, 46.0
Z = 5
ANCHO_PANEL = 820

PUNTOS = {  # mismos que lib.mjs PUNTOS_ASIA
    'pyongyang': (125.75, 39.03), 'seul': (126.98, 37.57), 'taipei': (121.56, 25.03), 'pekin': (116.4, 39.9),
    'vietnam_norte_17': (106.55, 17.4), 'vietnam_sur_17': (107.1, 16.75), 'hanoi': (105.85, 21.03), 'saigon': (106.7, 10.78),
}


def merc(lon, lat, z=Z):  # noqa: E302
    n = 2 ** z
    x = (lon + 180) / 360 * n * 256
    r = math.radians(lat)
    y = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n * 256
    return x, y


def mosaico():
    x0, y0 = merc(LON0, LAT1)
    x1, y1 = merc(LON1, LAT0)
    tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    alto = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256), dtype=np.float32)
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            im = np.asarray(Image.open(os.path.join(DIR, 'dem', str(Z), str(tx), f'{ty}.png')).convert('RGB'), dtype=np.float32)
            h = im[..., 0] * 256 + im[..., 1] + im[..., 2] / 256 - 32768
            alto[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = h
    ox, oy = tx0 * 256, ty0 * 256
    recorte = alto[int(y0 - oy):int(y1 - oy), int(x0 - ox):int(x1 - ox)]
    return recorte, (x0, y0, x1, y1)


def colorear(alto):
    """Relieve sombreado: mar en violeta profundo según profundidad, tierra en ocres y pardos con luz del noroeste."""
    gy, gx = np.gradient(alto)
    exag = 0.06
    nx, ny = -gx * exag, -gy * exag
    norm = np.sqrt(nx * nx + ny * ny + 1)
    luz = np.array([-0.6, -0.6, 0.53])
    luz = luz / np.linalg.norm(luz)
    sombra = np.clip((nx * luz[0] + ny * luz[1] + luz[2]) / norm, 0, 1)
    rgb = np.zeros(alto.shape + (3,), dtype=np.float32)
    mar = alto <= 0
    prof = np.clip(-alto / 9000.0, 0, 1)[..., None]
    rgb_mar = (1 - prof) * np.array([58, 52, 104]) + prof * np.array([14, 10, 34])
    t = np.clip(alto / 5000.0, 0, 1)[..., None]
    bajo, medio, alto_c = np.array([92, 96, 70]), np.array([150, 128, 92]), np.array([236, 228, 214])
    rgb_tierra = np.where(t < 0.4, bajo + (medio - bajo) * (t / 0.4), medio + (alto_c - medio) * ((t - 0.4) / 0.6))
    rgb = np.where(mar[..., None], rgb_mar * (0.75 + 0.25 * sombra[..., None]), rgb_tierra * (0.35 + 0.75 * sombra[..., None]))
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))


def anillos(geom):
    if geom['type'] == 'Polygon':
        return [geom['coordinates']]
    if geom['type'] == 'MultiPolygon':
        return geom['coordinates']
    return []


def dentro(lon, lat, geom):
    def en(anillo):
        c = False
        j = len(anillo) - 1
        for i in range(len(anillo)):
            xi, yi = anillo[i][0], anillo[i][1]
            xj, yj = anillo[j][0], anillo[j][1]
            if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
                c = not c
            j = i
        return c
    return any(en(p[0]) and not any(en(h) for h in p[1:]) for p in anillos(geom) if p)


def panel(base, caja, rasgos, titulo, sub, letra, letra_chica, destacar):
    x0, y0, x1, y1 = caja
    esc = ANCHO_PANEL / (x1 - x0)
    img = base.resize((ANCHO_PANEL, int((y1 - y0) * esc)), Image.LANCZOS).convert('RGBA')
    capa = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(capa)

    def px(lon, lat):
        mx, my = merc(lon, lat)
        return ((mx - x0) * esc, (my - y0) * esc)

    colores = [(255, 196, 92), (186, 140, 255), (120, 220, 200), (255, 140, 150), (150, 200, 255)]
    for k, (i, nombre) in enumerate(destacar):
        for p in anillos(rasgos[i]['geometry']):
            d.polygon([px(*c) for c in p[0]], fill=colores[k % len(colores)] + (70,))
    for f in rasgos:
        for p in anillos(f['geometry']):
            for r in p:
                d.line([px(*c) for c in r], fill=(255, 214, 140, 230), width=2)
    # Paralelo 17 (referencia)
    a, b = px(LON0, 17.0), px(LON1, 17.0)
    xx = a[0]
    while xx < b[0]:
        d.line([(xx, a[1]), (min(xx + 8, b[0]), a[1])], fill=(255, 255, 255, 150), width=1)
        xx += 14
    d.text((8, a[1] - 16), '17° N', fill=(255, 255, 255, 200), font=letra_chica)
    # Rótulos de los polígonos que prueban
    puestos = set()
    for k, (i, nombre) in enumerate(destacar):
        if i in puestos:
            continue
        puestos.add(i)
        lon, lat = rasgos[i]['_ancla']
        x, y = px(lon, lat)
        t = nombre if len(nombre) < 34 else nombre[:32] + '…'
        w = d.textlength(t, font=letra_chica)
        d.rounded_rectangle([x - 4, y - 2, x + w + 6, y + 17], 4, fill=(12, 8, 26, 200))
        d.text((x + 1, y), t, fill=colores[k % len(colores)] + (255,), font=letra_chica)
    img = Image.alpha_composite(img, capa)
    d2 = ImageDraw.Draw(img)
    d2.rectangle([0, 0, img.width, 58], fill=(10, 6, 22, 215))
    d2.text((14, 6), titulo, fill=(255, 210, 130, 255), font=letra)
    d2.text((14, 36), sub, fill=(205, 196, 232, 255), font=letra_chica)
    return img


def main():
    salida = sys.argv[1]
    alto, caja = mosaico()
    base = colorear(alto)
    try:
        letra = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 24)
        letra_chica = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 14)
    except OSError:
        letra = letra_chica = ImageFont.load_default()
    man = json.load(open(os.path.join(DIR, 'manifiesto.json'), encoding='utf-8'))
    hist = json.load(open(os.path.join(DIR, 'historia', '1950.geojson'), encoding='utf-8'))['features']
    hoy = json.load(open(os.path.join(DIR, 'vectores', 'paises.geojson'), encoding='utf-8'))['features']

    def destacados(rasgos):
        out = []
        for clave in ['pyongyang', 'seul', 'pekin', 'taipei', 'vietnam_norte_17', 'vietnam_sur_17']:
            lon, lat = PUNTOS[clave]
            for i, f in enumerate(rasgos):
                if dentro(lon, lat, f['geometry']):
                    f.setdefault('_ancla', (lon + 0.3, lat))
                    if all(i != j for j, _ in out):
                        out.append((i, f['properties']['nombre_es']))
                    break
        return out

    vis = lambda rs: [f for f in rs if any(LON0 - 20 < c[0] < LON1 + 20 and LAT0 - 15 < c[1] < LAT1 + 15 for p in anillos(f['geometry']) for c in p[0][::25])]
    hist_v, hoy_v = vis(hist), vis(hoy)
    a = panel(base, caja, hist_v, '1 de julio de 1950', 'CShapes 2.0 (ETH Zúrich) · CC BY-NC-SA 4.0', letra, letra_chica, destacados(hist_v))
    b = panel(base, caja, hoy_v, 'Hoy', 'Natural Earth 10m v5.1.2 · dominio público', letra, letra_chica, destacados(hoy_v))
    pie = 34
    lienzo = Image.new('RGB', (a.width * 2 + 12, a.height + pie), (8, 5, 18))
    lienzo.paste(a, (0, 0))
    lienzo.paste(b, (a.width + 12, 0))
    d = ImageDraw.Draw(lienzo)
    d.text((14, a.height + 9), f"Relieve: Terrain Tiles terrarium z{Z} (ETOPO1 de NOAA + GMTED2010 del USGS), tierra y fondo marino. Mercator. Generado sin navegador desde DIR_MUNDO ({man['generado'][:10]}).",
           fill=(190, 180, 220), font=letra_chica)
    # Paleta de 256 colores: la evidencia va a git y debe pesar poco.
    lienzo.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(salida, optimize=True)
    print(salida, lienzo.size)




def mundo(salida, anios=(1886, 1914, 1938, 1950, 1975, 2019)):
    """Planisferios de control (equirectangular) de varios años: estados en oro, dependencias en violeta, huecos a la vista."""
    ancho, alto_m = 720, 300
    try:
        letra = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 16)
    except OSError:
        letra = ImageFont.load_default()
    cols = 2
    filas = (len(anios) + cols - 1) // cols
    lienzo = Image.new('RGB', (cols * ancho + (cols - 1) * 8, filas * (alto_m + 26)), (8, 5, 18))
    for k, anio in enumerate(anios):
        rs = json.load(open(os.path.join(DIR, 'historia', f'{anio}.geojson'), encoding='utf-8'))['features']
        img = Image.new('RGB', (ancho, alto_m), (22, 16, 44))
        d = ImageDraw.Draw(img)
        px = lambda c: ((c[0] + 180) / 360 * ancho, (84 - c[1]) / (84 + 60) * alto_m)
        estados = sum(1 for f in rs if f['properties']['tipo'] == 'estado')
        for f in rs:
            color = (214, 170, 90) if f['properties']['tipo'] == 'estado' else (122, 96, 176)
            for p in anillos(f['geometry']):
                pts = [px(c) for c in p[0]]
                if len(pts) > 2:
                    d.polygon(pts, fill=color, outline=(20, 12, 30))
        x0, y0 = (k % cols) * (ancho + 8), (k // cols) * (alto_m + 26)
        lienzo.paste(img, (x0, y0 + 24))
        ImageDraw.Draw(lienzo).text((x0 + 6, y0 + 3), f'{anio}: {len(rs)} polígonos, {estados} estados (oro) y {len(rs) - estados} dependencias (violeta)', fill=(230, 214, 255), font=letra)
    lienzo.save(salida, optimize=True)
    print(salida, lienzo.size)


# ---------------------------------------------------------------------------------------------------------------
# Ronda 2 (2 dic 2026): una región en varios años, para comprobar las correcciones de correcciones.mjs sin navegador.
# ---------------------------------------------------------------------------------------------------------------

CASOS = {
    'corea': dict(caja=(124.0, 33.0, 131.0, 43.2), z=7, anios=(1950, 1954), linea=('lat', 38.0, '38° N'),
                  titulo='Corea: el paralelo 38 hasta el armisticio (27 jul 1953), la línea de demarcación después',
                  puntos={'Kaesong': (126.55, 37.97, 6, -24), 'Ongjin': (125.36, 37.93, -60, 10), 'Seúl': (126.98, 37.57), 'Sokcho': (128.59, 38.2), 'Pionyang': (125.75, 39.03)}),
    'vietnam': dict(caja=(101.5, 8.0, 110.0, 23.6), z=6, anios=(1954, 1955), linea=('lat', 17.0, '17° N'),
                    titulo='Vietnam: el 1 jul 1954 aún sin partir (Ginebra, 21 jul 1954); el 1 jul 1955, partido',
                    puntos={'Hanói': (105.85, 21.03), 'Hue': (107.58, 16.47), 'Saigón': (106.7, 10.8)}),
    'petsamo': dict(caja=(26.5, 67.6, 33.5, 70.3), z=7, anios=(1919, 1942, 1946), linea=None,
                    titulo='Petsamo: ruso hasta Tartu (1920), finlandés de 1921 a 1944 (armisticio del 19 sep 1944), soviético después',
                    puntos={'Pechenga': (31.17, 69.55), 'Ivalo': (27.55, 68.66)}),
    'kinmen': dict(caja=(117.6, 23.9, 119.2, 25.0), z=7, anios=(1949, 1950), linea=None,
                   titulo='Kinmen: con la República de China desde dic 1949 (antes, en la China continental)',
                   puntos={'Kinmen': (118.38, 24.45), 'Xiamen': (118.1, 24.48)}),
}


def mosaico_caja(caja, z):
    lon0, lat0, lon1, lat1 = caja
    x0, y0 = merc(lon0, lat1, z)
    x1, y1 = merc(lon1, lat0, z)
    tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    alto = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256), dtype=np.float32)
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            im = np.asarray(Image.open(os.path.join(DIR, 'dem', str(z), str(tx), f'{ty}.png')).convert('RGB'), dtype=np.float32)
            alto[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = im[..., 0] * 256 + im[..., 1] + im[..., 2] / 256 - 32768
    ox, oy = tx0 * 256, ty0 * 256
    return alto[int(y0 - oy):int(y1 - oy), int(x0 - ox):int(x1 - ox)], (x0, y0, x1, y1)


def panel_anio(base, caja_px, z, rasgos, anio, caso, letra, chica, ancho):
    x0, y0, x1, y1 = caja_px
    esc = ancho / (x1 - x0)
    img = base.resize((ancho, int((y1 - y0) * esc)), Image.LANCZOS).convert('RGBA')
    capa = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(capa)

    def px(lon, lat):
        mx, my = merc(lon, lat, z)
        return ((mx - x0) * esc, (my - y0) * esc)

    colores = [(255, 186, 72), (150, 110, 255), (80, 210, 190), (255, 110, 140), (120, 180, 255), (220, 230, 90)]
    lon0, lat0, lon1, lat1 = caso['caja']
    visibles = [f for f in rasgos if any(lon0 - 3 < c[0] < lon1 + 3 and lat0 - 3 < c[1] < lat1 + 3 for p in anillos(f['geometry']) for c in p[0])]
    for k, f in enumerate(sorted(visibles, key=lambda f: f['properties']['gwcode'])):
        col = colores[k % len(colores)]
        for p in anillos(f['geometry']):
            d.polygon([px(*c) for c in p[0]], fill=col + (78,))
    for f in visibles:
        for p in anillos(f['geometry']):
            for r in p:
                d.line([px(*c) for c in r], fill=(255, 214, 140, 235), width=2)
    if caso['linea']:
        _, v, txt = caso['linea']
        a, b = px(lon0, v), px(lon1, v)
        xx = a[0]
        while xx < b[0]:
            d.line([(xx, a[1]), (min(xx + 8, b[0]), a[1])], fill=(255, 255, 255, 170), width=1)
            xx += 14
        d.text((6, a[1] - 16), txt, fill=(255, 255, 255, 220), font=chica)
    # Nombre de época de cada polígono, sobre su punto interior más grande dentro de la vista
    for f in visibles:
        mejor = None
        for p in anillos(f['geometry']):
            pts = [c for c in p[0] if lon0 < c[0] < lon1 and lat0 < c[1] < lat1]
            if len(pts) > 3 and (mejor is None or len(pts) > len(mejor)):
                mejor = pts
        if not mejor:
            continue
        cx = sum(c[0] for c in mejor) / len(mejor)
        cy = sum(c[1] for c in mejor) / len(mejor)
        if not dentro(cx, cy, f['geometry']):
            continue
        x, y = px(cx, cy)
        t = f['properties'].get('nombre_epoca') or f['properties']['nombre_es']
        t = t if len(t) < 44 else t[:42] + '…'
        w = d.textlength(t, font=chica)
        d.rounded_rectangle([x - w / 2 - 4, y - 2, x + w / 2 + 4, y + 17], 4, fill=(12, 8, 26, 200))
        d.text((x - w / 2, y), t, fill=(255, 230, 190, 255), font=chica)
    for nombre, punto in caso['puntos'].items():
        lon, lat = punto[0], punto[1]
        dx, dy = (punto[2], punto[3]) if len(punto) > 2 else (7, -8)
        x, y = px(lon, lat)
        dueno = next((f['properties'] for f in rasgos if dentro(lon, lat, f['geometry'])), None)
        d.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(255, 255, 255, 255), outline=(20, 10, 40, 255))
        etiqueta = f"{nombre}: {(dueno or {}).get('nombre_epoca', 'sin polígono')}"
        d.text((x + dx, y + dy), etiqueta, fill=(255, 255, 255, 255), font=chica, stroke_width=2, stroke_fill=(10, 6, 22, 255))
    img = Image.alpha_composite(img, capa)
    d2 = ImageDraw.Draw(img)
    d2.rectangle([0, 0, img.width, 40], fill=(10, 6, 22, 215))
    d2.text((12, 8), f'1 de julio de {anio}', fill=(255, 210, 130, 255), font=letra)
    return img


def correcciones(carpeta, casos=None):
    os.makedirs(carpeta, exist_ok=True)
    try:
        letra = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 22)
        chica = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 13)
    except OSError:
        letra = chica = ImageFont.load_default()
    man = json.load(open(os.path.join(DIR, 'manifiesto.json'), encoding='utf-8'))
    for clave in (casos or CASOS):
        caso = CASOS[clave]
        alto, caja_px = mosaico_caja(caso['caja'], caso['z'])
        base = colorear(alto)
        ancho = 620 if len(caso['anios']) <= 2 else 470
        paneles = []
        for anio in caso['anios']:
            rs = json.load(open(os.path.join(DIR, 'historia', f'{anio}.geojson'), encoding='utf-8'))['features']
            paneles.append(panel_anio(base, caja_px, caso['z'], rs, anio, caso, letra, chica, ancho))
        cab, pie = 34, 30
        lienzo = Image.new('RGB', (sum(p.width for p in paneles) + 10 * (len(paneles) - 1), paneles[0].height + cab + pie), (8, 5, 18))
        d = ImageDraw.Draw(lienzo)
        d.text((12, 8), caso['titulo'], fill=(255, 220, 160), font=chica)
        x = 0
        for p in paneles:
            lienzo.paste(p, (x, cab))
            x += p.width + 10
        d.text((12, cab + paneles[0].height + 8),
               f"historia/{{año}}.geojson de DIR_MUNDO ({man['generado'][:16]}Z) · CShapes 2.0 con correcciones declaradas (correcciones.mjs) · relieve Terrain Tiles z{caso['z']} · Mercator · sin navegador",
               fill=(190, 180, 220), font=chica)
        salida = os.path.join(carpeta, f'{clave}.png')
        lienzo.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(salida, optimize=True)
        print(salida, lienzo.size)


if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[1] == '--mundo':
        mundo(sys.argv[2])
    elif len(sys.argv) > 2 and sys.argv[1] == '--correcciones':
        correcciones(sys.argv[2], sys.argv[3:] or None)
    else:
        main()
