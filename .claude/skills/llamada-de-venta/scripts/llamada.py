#!/usr/bin/env python3
"""La llamada de venta: el guion de TU llamada, dibujado en tu Lienzo como un proceso que se sigue.

    L=".claude/skills/llamada-de-venta/scripts/llamada.py"
    python3 $L nuevo [--oferta "<nombre>"]     # crea mi-negocio/llamada.json con el método y lo que ya dice tu oferta
    python3 $L revisar                          # qué falta adaptar a tu avatar y a tu oferta (no escribe nada)
    python3 $L lienzo [--ensayo]                # dibuja o actualiza «La llamada de venta · <oferta>» en el Lienzo

- La fuente es `llamada.json` (esquema `arbrain.llamada/v1`; campos en `references/datos.md`, un caso inventado en
  `references/ejemplo.json`). `nuevo` lo siembra con el método (`references/metodo.md`) y guarda al lado lo que ya
  dicen tu `02-oferta.md`, tu `avatar.md` y tu `voz-del-cliente.json`, para adaptar las preguntas sin volver a preguntar.
- La hoja: un riel de fases a la izquierda con su chip de minutos y su rango, las preguntas en cajas unidas por
  flechas al centro, un semáforo verde/rojo bajo cada fase (el rojo regresa o reagenda), columnas por perfil donde
  cambian las preguntas y paneles al costado (anota literal, estrella polar, las 3 objeciones, nunca).
- Sobre la base `.claude/skills/canvas/scripts/lienzo_vivo.py`: lo que una mano mueva, edite o borre en el Lienzo se
  respeta al volver a correr. `lienzo` solo escribe dentro de la app Arbrain; fuera dice `sin_app`.
- Códigos: 0 bien, 2 faltan datos o hay un error en el archivo, 3 alto (ya existe: se continúa, no se reemplaza).
- Sin dependencias: Python 3 de fábrica. En Windows usa `python` si `python3` no existe.
"""
from __future__ import annotations

import argparse
import copy
import datetime as dt
import json
import re
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
SKILLS = AQUI.parents[1]
sys.path.insert(0, str(SKILLS / "canvas" / "scripts"))
import lienzo_vivo as LV  # noqa: E402

ESQUEMA = "arbrain.llamada/v1"
FASES = ["antes", "conexion", "marco", "punto_a", "punto_b", "chequeo", "pitch", "dudas", "precio", "cobro"]
NOMBRE_FASE = {"antes": "ANTES", "conexion": "CONEXIÓN", "marco": "MARCO", "punto_a": "PUNTO A", "punto_b": "PUNTO B",
               "chequeo": "CHEQUEO", "pitch": "PITCH", "dudas": "DUDAS", "precio": "PRECIO", "cobro": "COBRO"}
HUECO = "___"


class Alto(Exception):
    """Algo impide escribir sin el sí del dueño (código 3)."""


def txt(x) -> bool:
    return isinstance(x, str) and x.strip() != ""


# ── El método de fábrica: la estructura que no cambia. Lo que lleva «___» o «A · ___» se adapta a TU avatar. ─────────

def fabrica(oferta: str, hoy: dt.date) -> dict:
    q = lambda texto, nota=None, **kw: {"texto": texto, **({"nota": nota} if nota else {}), **kw}
    return {
        "esquema": ESQUEMA, "oferta": oferta, "fecha": hoy.isoformat(), "duracion": 45,
        "cabecera": {"notas": ["Todas las llamadas idénticas. Grabando, con su permiso.",
                               "Busco saber si le sirvo. Si sí, lo ayudo. Si no, también."]},
        "perfiles": [
            {"nombre": "A · ___", "detalle": "en qué punto está (una fase de tu avatar)", "le_vendes": "qué le vendes a este perfil",
             "marco": "A: «Mejor así: ___.»", "preguntas": ["«¿___?»", "«¿___?»", "«¿___?»", "«¿Por qué ___?»"]},
            {"nombre": "B · ___", "detalle": "en qué punto está (otra fase de tu avatar)", "le_vendes": "qué le vendes a este perfil",
             "marco": "B: «Mejor así: ___.»", "preguntas": ["«¿___?»", "«¿___?»", "«¿___?»", "«¿Por qué ___?»"]},
        ],
        "fases": {
            "antes": {"seg": 90, "lee": "Lee lo que llenó al agendar · ¿es A o B?", "nota": "su prioridad · su tiempo · su miedo (munición)"},
            "conexion": {"min": 5, "preguntas": [
                q("«¡Nombre! ¿Me escuchas? ¿Desde dónde te conectas?»", "«Grabo para acompañarte mejor, ¿va?» · cámara prendida"),
                q("«¿Qué fue lo que más te sirvió de lo que te mandé?»", "lo guardas para el final"),
                q("«¿Qué te hizo agendar? ¿Por qué ahora y no hace 6 meses?»", "vago → «¿para resolver qué?»"),
                q("«Cuando metes dinero serio, ¿lo decides tú o con alguien?»", "con alguien → reagenda con esa persona: «¿jueves o viernes?»")],
                "verde": "receptivo, decide él y ya sabe con qué necesita ayuda",
                "rojo_titulo": "ROJO → REAGENDA", "rojo": "falta quien decide · no vio lo que le mandaste · no tiene el tiempo completo"},
            "marco": {"min": 2, "extra": "quien pregunta, lleva la llamada",
                      "texto": "«Primero me cuentas dónde estás y a dónde quieres llegar. Si veo que te puedo ayudar, te enseño cómo "
                               "trabajamos y cuánto es, y decides tú, aquí. Si veo que no es para ti, te lo digo yo primero. ¿Te late?»",
                      "verde": "asiente, en el mismo barco, se deja ayudar",
                      "rojo": "a la defensiva o quiere llevar él la llamada → «¿qué no te cuadra?» y vuelves al marco"},
            "punto_a": {"min": 13, "extra": "aquí vive la venta",
                        "profundiza": "Cada respuesta general → «¿Me das un ejemplo?» · «¿Y qué pasó después?» · «¿Para qué?» ×3",
                        "cajas": [{"t": "1 VEHÍCULO", "s": "«no sé cómo»"}, {"t": "2 INTERNA", "s": "«no sé si yo puedo»"},
                                  {"t": "3 EXTERNA", "s": "«mi ___ no me deja»"}],
                        "verde": "encontraste el dolor real: lo dice de corazón",
                        "rojo_titulo": "ROJO → VUELVE", "rojo": "«todo bien», «quiero crecer». Sin dolor no hay pitch"},
            "punto_b": {"min": 3, "preguntas": [
                q("«¿Qué te gustaría conseguir? ¿Qué número?»"),
                q("«¿Lo ves factible?»", "que lo diga él; luego tú le das tu opinión honesta"),
                q("«¿Qué crees que te ha faltado para no haberlo hecho ya?»"),
                q("«¿Qué cambiaría en tu vida si lo logras?»"),
                q("«¿Y si en 12 meses sigues igual que hoy?»", pausa=True)],
                "verde": "tienes su objetivo y lo que pasa si no lo logra → con eso armas el pitch",
                "rojo_titulo": "ROJO → VUELVE", "rojo": "no hay estrella polar clara"},
            "chequeo": {"min": 1, "preguntas": [
                q("«Estás en ___, quieres ___ porque ___, y te frena ___. ¿Es eso?»"),
                q("«Me dijiste que cuentas con ___ para invertir. ¿Sigue así?»"),
                q("«Si tiene sentido trabajar juntos, ¿podrías empezar ya?»")],
                "verde_titulo": "SÍ A TODO", "verde": "«Cualificas. Te cuento cómo trabajamos.»",
                "rojo_titulo": "NO → REAGENDA SIN PITCH", "rojo": "«Lo vemos con calma el ___ a las ___.» El pitch y el precio son tus ases"},
            "pitch": {"min": 5, "apertura": "«Me dijiste que quieres ___ porque ___. Lo que hacemos juntos es ___, para que en ___ tengas ___.»",
                      "nota": "vende el destino, no el avión",
                      "pilares": [{"t": "PILAR 1", "s": "«me dijiste que ___» → ___"}, {"t": "PILAR 2", "s": "«me dijiste que ___» → ___"},
                                  {"t": "PILAR 3", "s": "«me dijiste que ___» → ___"}],
                      "prueba": q("tu prueba: un caso, una demo o lo que ya le diste", "«Eres de mis primeros clientes: por eso ___.» (la razón de tu precio de hoy)"),
                      "garantia": q("tu garantía: «si ___ y no llegas, ___»", "+ tus bonos")},
            "dudas": {"min": 3, "preguntas": [
                q("«¿Qué dudas tienes?»", "antes del precio. Si no tiene ninguna, es mala señal: insiste"),
                q("«Del 1 al 10, ¿dónde estás?» → «¿Qué le falta para un 10?»", "lo resuelves y vuelves a preguntar"),
                q("«Entonces es lo que necesitas y solo queda la inversión, ¿verdad?»")],
                "verde_titulo": "10 → PRECIO", "verde": "ya confía en ti y en sí: solo queda el número",
                "rojo_titulo": "DUDOSO → VUELVE", "rojo": "un 5 que no sube: vuelves a punto A, o reagendas. El precio no sale"},
            "precio": {"min": 4, "extra": "tu as bajo la manga",
                       "escalones": [{"n": HUECO, "texto": "«La inversión es ___.» Entero, una vez."},
                                     {"n": "RAZÓN", "texto": "«Hoy es ___, porque ___»"},
                                     {"n": "PAGOS", "texto": "«___ en ___ pagos»"},
                                     {"n": "CONTADO", "texto": "«___ de contado»"}],
                       "entre": ["silencio, que lo sienta", "pausa", "¿cómo prefieres?"],
                       "pregunta": q("«¿En pagos o de contado?»", "«uf» no es no → «¿Te parece mucho para ti?»")},
            "cobro": {"min": 9, "pasos": [
                q("SÍ → te callas. «Va, lo dejamos listo ahorita.»"),
                q("«¿Con qué correo vas a pagar?»", "tu link listo antes de la llamada"),
                q("Link de pago → chat de la llamada → paga contigo", "una segunda forma de pago por si rebota la tarjeta"),
                q("Confirmas que entró ✓", "si hoy no puede todo: un apartado hoy, aunque sea mínimo")],
                "bienvenida": "«Bienvenido. El primer paso es ___. Lo primero que trabajamos es ___ (su frase).»"},
        },
        "paneles": {
            "anota": {"campos": ["MOTIVO", "SU FRENO", "SU NÚMERO", "TIEMPO", "DINERO", "DECIDE"],
                      "nota": "Sus palabras de ahora son tus respuestas del final: «hace 20 minutos me dijiste…»"},
            "estrella": {"preguntas": [{"lab": "SIGNIFICADO", "q": "«¿A qué te refieres con ___?»"},
                                       {"lab": "TIEMPO", "q": "«¿En cuánto? ¿Por qué ahora?»"},
                                       {"lab": "CANTIDAD", "q": "«¿De cuánto a cuánto?»"},
                                       {"lab": "RAZÓN", "q": "«¿Para qué? ¿Qué te permitiría?»"},
                                       {"lab": "SENTIDO", "q": "«¿Por qué así y no de otra forma?»"},
                                       {"lab": "SOLUCIONES", "q": "«¿Qué has intentado?»"}],
                         "escalera": [{"lab": "1 · LO QUE TE DICE", "q": "«___»"}, {"lab": "2 · EL PROBLEMA QUE TE DICE", "q": "«___»"},
                                      {"lab": "3 · EL DOLOR REAL", "q": "«___»"}],
                         "puentes": ["↓ «¿para qué?»", "↓ «¿y eso qué te cuesta?»"]},
            "objeciones": {"lista": [{"t": "Precio", "s": "«¿Te parece caro?» con tu convicción, no la suya"},
                                     {"t": "No confía en ti", "s": "tu prueba + tu garantía"},
                                     {"t": "No confía en sí", "s": "«me dijiste que ___» (sus palabras del punto A)"}],
                           "miedo": "todas = miedo a no recuperar la inversión",
                           "notas": ["«Lo tengo que pensar» → «¿Qué exactamente: si te funciona, la inversión o algo que no quedó claro?» → "
                                     "«me dijiste que llevas ___ igual, ¿otros 12 meses?»",
                                     "3 preguntas: ¿te acerca a tu número? · ¿tienes la inversión? · ¿conmigo mejor que solo? → tres sí = ya decidió"],
                           "limite": "Máx. 3 veces. Si no, sales con fecha en el calendario. Nunca el precio por chat."},
            "nunca": "precio por chat · decir «pago» en lugar de «inversión» · descuento por persona · casos inventados · "
                     "«¿alguna duda?» al final · «te guardo tu lugar» si no es cierto · alargarte: la siguiente llamada entra a su hora",
        },
        "de_tu_oferta": {}, "de_tu_avatar": {},
    }


# Lo que tiene que ser TUYO antes de usar la hoja en una llamada (si sigue igual que de fábrica, `revisar` lo dice).
PROPIOS = [
    ("perfiles", "perfiles: uno o dos perfiles de TU avatar (sus fases), con sus preguntas del punto A"),
    ("fases.punto_a.cajas", "fases.punto_a.cajas: qué lo frena, con las frases de TU cliente (vehículo, interna, externa)"),
    ("paneles.estrella.escalera", "paneles.estrella.escalera: un ejemplo de tu avatar de lo que dice → el problema → el dolor real"),
    ("fases.pitch.pilares", "fases.pitch.pilares: los pilares de TU vehículo (sale de la pieza 3 de tu oferta)"),
    ("fases.pitch.prueba", "fases.pitch.prueba: tu prueba real (un caso, una demo, lo que ya le diste) y la razón de tu precio de hoy"),
    ("fases.pitch.garantia", "fases.pitch.garantia: tu garantía (pieza 9 de tu oferta) y tus bonos"),
    ("fases.precio.escalones", "fases.precio.escalones: tu precio, su razón, tus pagos y tu contado (pieza 10 de tu oferta)"),
    ("fases.cobro.bienvenida", "fases.cobro.bienvenida: el primer paso real de tu entrega"),
]


def tomar(d: dict, ruta: str):
    for k in ruta.split("."):
        d = (d or {}).get(k) if isinstance(d, dict) else None
    return d


# ── Dónde vive ───────────────────────────────────────────────────────────────────────────────────────────────────────

def carpeta_de(carpeta: str | None) -> Path:
    if carpeta:
        return Path(carpeta).expanduser().resolve()
    return LV.raiz() / ".claude" / "memory" / "project" / "mi-negocio"


def relativa(ruta: Path) -> str:
    try:
        return ruta.resolve().relative_to(LV.raiz().resolve()).as_posix()
    except ValueError:
        return ruta.as_posix()


def leer_json(ruta: Path):
    try:
        return json.loads(ruta.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return None


def leer_datos(c: Path) -> dict:
    d = leer_json(c / "llamada.json")
    if d is None:
        raise FileNotFoundError(f"No hay llamada.json en {relativa(c)}: empieza con «nuevo».")
    if d.get("esquema") != ESQUEMA:
        raise ValueError(f"llamada.json no dice esquema «{ESQUEMA}».")
    return d


# ── Sembrar: lo que ya dicen tu oferta y tu avatar, al lado del guion ────────────────────────────────────────────────

PIEZAS = {1: "avatar", 2: "promesa", 3: "vehiculo", 5: "dolores", 8: "bonos", 9: "garantia", 10: "precio", 11: "pitch"}


def de_la_oferta(md: str) -> tuple[str, dict]:
    """El nombre de la oferta y, de cada pieza que alimenta la llamada, sus renglones con dato (sin «sin dato» ni «___»)."""
    m = re.search(r"^#\s*Mi oferta\s*·\s*([^·\n]+)", md, re.M)
    nombre = m.group(1).strip() if m and "[" not in m.group(1) else ""
    out = {}
    corto = re.search(r"^>\s*(?:En 2 o 3 renglones:)?\s*(.+)$", md, re.M)
    if corto and "[" not in corto.group(1):
        out["en_corto"] = corto.group(1).strip()
    for n, clave in PIEZAS.items():
        sec = re.search(rf"^##\s*{n}\s*·[^\n]*\n(.*?)(?=^##\s|\Z)", md, re.M | re.S)
        lineas = []
        for linea in (sec.group(1).splitlines() if sec else []):
            s = linea.strip()
            if not s or s.startswith("|---") or HUECO in s or "sin dato" in s.lower():
                continue
            valor = s.split(":", 1)[1].strip() if s.startswith("-") and ":" in s else s.lstrip("-| ").strip()
            if valor and not re.fullmatch(r"[|\s]*", valor):
                lineas.append(s.lstrip("- ").strip())
        if lineas:
            out[clave] = "\n".join(lineas)[:1200]
    return nombre, out


CLAVES_AVATAR = [("idea", r"idea"), ("fases", r"fase"), ("estado", r"estado actual"), ("infierno", r"infierno|frustraci"),
                 ("teme", r"teme|miedo"), ("como_compra", r"c[oó]mo compra"), ("anti_avatar", r"anti"),
                 ("filtro", r"filtro"), ("lenguaje", r"lenguaje"), ("insight", r"insight")]


def del_avatar(md: str) -> dict:
    """Las secciones de `avatar.md` que cambian las preguntas: sus fases (perfiles A/B), su infierno, cómo compra…"""
    out = {}
    partes = re.split(r"^#{2,4}\s+", md, flags=re.M)[1:]
    for p in partes:
        titulo, _, cuerpo = p.partition("\n")
        t = titulo.lower()
        for clave, patron in CLAVES_AVATAR:
            if clave not in out and re.search(patron, t) and cuerpo.strip():
                out[clave] = cuerpo.strip()[:900]
                break
    return out


def nuevo(c: Path, oferta: str | None, hoy: dt.date) -> dict:
    ruta = c / "llamada.json"
    if ruta.exists():
        raise Alto(f"Ya existe {relativa(ruta)}: continúa ese guion en lugar de empezar otro.")
    sembrado, falta = [], []
    nombre, de_oferta = "", {}
    md_oferta = c / "02-oferta.md"
    if md_oferta.exists():
        nombre, de_oferta = de_la_oferta(md_oferta.read_text(encoding="utf-8"))
    nombre = oferta or nombre
    if not txt(nombre):
        raise ValueError("Falta el nombre de tu oferta: --oferta \"<nombre>\" (o arma primero tu oferta con la skill «oferta»).")
    d = fabrica(nombre, hoy)
    d["de_tu_oferta"] = de_oferta
    if de_oferta:
        sembrado.append("de tu oferta: " + ", ".join(k for k in de_oferta))
    falta += [f"oferta · {v}" for k, v in PIEZAS.items() if v not in de_oferta]
    if not md_oferta.exists():
        falta.insert(0, "no hay 02-oferta.md: sin oferta no hay pitch ni precio (skill «oferta»)")
    av = c / "avatar.md"
    if av.exists():
        d["de_tu_avatar"] = del_avatar(av.read_text(encoding="utf-8"))
        if d["de_tu_avatar"]:
            sembrado.append("de tu avatar: " + ", ".join(d["de_tu_avatar"]))
    else:
        falta.append("no hay avatar.md: los perfiles A/B y las preguntas salen de la pieza 1 de tu oferta o se preguntan")
    voz = leer_json(c / "voz-del-cliente.json")
    citas = voz if isinstance(voz, list) else (voz or {}).get("citas") or []
    objeciones = [x.get("texto") for x in citas if isinstance(x, dict) and txt(x.get("texto")) and str(x.get("tipo", "")).startswith("obje")]
    if objeciones:
        d["de_tu_avatar"]["objeciones_oidas"] = objeciones[:8]
        sembrado.append(f"{len(objeciones[:8])} objeciones de tu voz del cliente")
    LV.guardar(ruta, json.dumps(d, ensure_ascii=False, indent=2) + "\n")
    return {"ok": True, "creado": relativa(ruta), "sembrado": sembrado, "sin_material": falta,
            "sigue": "revisar: dice qué partes siguen de fábrica y hay que adaptar a tu avatar y tu oferta"}


# ── Revisar ──────────────────────────────────────────────────────────────────────────────────────────────────────────

def minutos(d: dict) -> list[tuple[str, float]]:
    return [(f, float((d.get("fases") or {}).get(f, {}).get("min") or 0)) for f in FASES if f != "antes"]


def revisar(d: dict) -> dict:
    errores, faltan, avisos = [], [], []
    if not txt(d.get("oferta")):
        errores.append("oferta: falta el nombre de tu oferta")
    F = d.get("fases") or {}
    for f in FASES:
        if not isinstance(F.get(f), dict):
            errores.append(f"fases.{f}: falta la fase (van las diez, en orden: {', '.join(FASES)})")
    perfiles = d.get("perfiles") or []
    if not 1 <= len(perfiles) <= 2:
        errores.append("perfiles: uno o dos. Si tienes más, son el mismo avatar en otra fase o tu marketing trae a todos")
    for i, p in enumerate(perfiles):
        if not txt(p.get("nombre")):
            errores.append(f"perfiles[{i + 1}].nombre: falta")
        if len([x for x in p.get("preguntas") or [] if txt(x)]) < 2:
            errores.append(f"perfiles[{i + 1}].preguntas: al menos dos preguntas del punto A")
    for f, campo, lo, hi in (("conexion", "preguntas", 1, 6), ("punto_b", "preguntas", 1, 6), ("chequeo", "preguntas", 1, 4),
                             ("dudas", "preguntas", 1, 4), ("cobro", "pasos", 1, 6), ("precio", "escalones", 1, 4),
                             ("pitch", "pilares", 1, 3), ("punto_a", "cajas", 3, 3)):
        n = len((F.get(f) or {}).get(campo) or [])
        if not lo <= n <= hi:
            errores.append(f"fases.{f}.{campo}: van de {lo} a {hi} (hay {n})")
    for f in FASES:
        if f == "antes":
            continue
        v = (F.get(f) or {}).get("min")
        if not isinstance(v, (int, float)) or v <= 0:
            errores.append(f"fases.{f}.min: los minutos de la fase, en número")
    obj = ((d.get("paneles") or {}).get("objeciones") or {}).get("lista") or []
    if len(obj) != 3:
        errores.append("paneles.objeciones.lista: son tres (precio, no confía en ti, no confía en sí)")
    # lo que tiene que ser suyo
    base = fabrica("x", dt.date.today())
    for ruta, que in PROPIOS:
        if tomar(d, ruta) == tomar(base, ruta):
            faltan.append(que)
    for i, p in enumerate(perfiles):
        if HUECO in str(p.get("nombre")) or p.get("preguntas") == base["perfiles"][0]["preguntas"]:
            faltan.append(f"perfiles[{i + 1}]: nombre y preguntas en palabras de tu avatar")
    esc = (F.get("precio") or {}).get("escalones") or []
    if esc and HUECO in str(esc[0].get("n")):
        faltan.append("fases.precio.escalones[1].n: tu precio, el número que dices entero y una vez")
    total = sum(m for _, m in minutos(d))
    dur = d.get("duracion")
    if isinstance(dur, (int, float)) and total and abs(total - dur) > 0.01:
        avisos.append(f"los minutos de las fases suman {total:g} y la llamada dura {dur:g}: ajusta una de las dos")
    faltan = list(dict.fromkeys(faltan))
    return {"ok": not errores, "errores": errores, "faltan": faltan, "avisos": avisos, "minutos": total,
            "ejemplo": bool(d.get("ejemplo"))}


# ── Dibujar: la hoja del proceso ─────────────────────────────────────────────────────────────────────────────────────

MOR, MOR_S, MOR_L = "#6d4aff", "#efeaff", "#a99cf0"
TINTA, MED, LOW, LINEA = "#27272a", "#52525b", "#8a8a94", "#d9d6e8"
VER, VER_T, VER_B = "#d9f5d0", "#1f6b1a", "#9fd893"
ROJ, ROJ_T, ROJ_B = "#ffd9d6", "#9b1c12", "#f0b4ae"
ORO, ORO_T, ORO_B = "#fff3c4", "#7a5a00", "#e0b100"
AZUL = "#cfe0ff"

RAIL_X, RAIL_W = 80, 330
FLOW_X, FLOW_W = 500, 1380
SIDE_X, SIDE_W = 1980, 880
SHEET_W = SIDE_X + SIDE_W + 80
BOX_W = 1040
CENTRO = FLOW_X + FLOW_W / 2
CW = 620                                  # ancho de una columna de perfil


class Hoja(LV.Pagina):
    """Una hoja de proceso: no lleva capítulos (se lee de arriba abajo), así que ese aviso de la base no aplica."""

    def revisar(self) -> list[str]:
        return [a for a in super().revisar() if "capítulos" not in a]

    def camara(self) -> dict:
        z = round(1400 / SHEET_W, 4)                # el ancho de la hoja llena la pantalla; arriba, la cabecera
        return {"x": round(SHEET_W / 2), "y": round(800 / z / 2), "zoom": z}


def alto_txt(texto: str, w: float, tam: float, peso: int) -> float:
    return tam * 1.25 * len(LV.cortar(texto, w, tam, peso))


def minuto(m: float) -> str:
    s = int(round(m * 60))
    return f"{s // 60}:{s % 60:02d}"


def chip_de(f: str, fase: dict) -> str:
    if f == "antes":
        return f"{int(fase.get('seg') or 90)} S"
    m = float(fase.get("min") or 0)
    return f"{m:g} MIN"


class Dibujo:
    def __init__(self, P: Hoja):
        self.P = P
        self.entradas: dict[str, str] = {}
        self.verdes: dict[str, str] = {}

    # primitivas
    def rect(self, id_, x, y, w, h, fill, stroke, grosor=4, radio=10, z=2, dash=False):
        e = self.P._base(id_, "shape", x, y, w, h, z, None)
        tr = {"width": grosor, "radius": radio, "explicit": True}
        if dash:
            tr["style"] = "dashed"
        e.update({"shape": "rect", "role": "drawn", "tint": "morado", "color": {"fill": fill, "stroke": stroke, "explicit": True}, "trazo": tr})
        return e

    def txt(self, id_, x, y, w, texto, tam=26, peso=650, color=TINTA, align="center", z=16) -> float:
        ls = LV.cortar(texto, w, tam, peso)
        e = self.P._base(id_, "text", x, y, w, tam * 1.25 * len(ls), z, None)
        e.update({"text": " ".join(ls), "lines": ls, "align": align,
                  "style": {"size": tam, "family": "montserrat", "weight": peso, "lineHeight": 1.25},
                  "color": {"text": color, "explicit": True}})
        return tam * 1.25 * len(ls)

    def caja(self, id_, x, y, w, texto, sub=None, fill="#ffffff", stroke=MOR_L, tc=TINTA, sc=MED, tam=27, peso=650, stam=21,
             dash=False, grosor=4, align="center", pad=24) -> float:
        iw = w - 2 * pad - 16
        h = pad * 2 + alto_txt(texto, iw, tam, peso)
        if txt(sub):
            h += 10 + alto_txt(sub, iw, stam, 450)
        self.rect(id_, x, y, w, h, fill, stroke, grosor=grosor, dash=dash)
        cy = y + pad + self.txt(f"{id_}:t", x + pad + 8, y + pad, iw, texto, tam, peso, tc, align)
        if txt(sub):
            self.txt(f"{id_}:s", x + pad + 8, cy + 10, iw, sub, stam, 450, sc, align)
        return h

    def sticky(self, id_, x, y, w, titulo, texto, verde=True) -> float:
        f, t, b = (VER, VER_T, VER_B) if verde else (ROJ, ROJ_T, ROJ_B)
        return self.caja(id_, x, y, w, titulo, texto, fill=f, stroke=b, tc=t, sc=t, tam=24, peso=800, stam=22, grosor=3)

    def el(self, id_) -> dict:
        return next(e for e in self.P.els if e["id"] == id_)

    def flecha(self, a, b, fp="s", tp="n", label=None, kind="flujo", puntos=None):
        if puntos is None:
            ea, eb = self.el(a), self.el(b)
            ancla = lambda n, p: {"n": (n["x"] + n["width"] / 2, n["y"]), "s": (n["x"] + n["width"] / 2, n["y"] + n["height"]),
                                  "e": (n["x"] + n["width"], n["y"] + n["height"] / 2), "w": (n["x"], n["y"] + n["height"] / 2)}[p]
            p1, p2 = ancla(ea, fp), ancla(eb, tp)
            if fp in "ew":
                medios = [((p1[0] + p2[0]) / 2, p1[1]), ((p1[0] + p2[0]) / 2, p2[1])]
            else:
                medios = [(p1[0], (p1[1] + p2[1]) / 2), (p2[0], (p1[1] + p2[1]) / 2)]
            puntos = [{"x": round(x, 1), "y": round(y, 1)} for x, y in [p1, *medios, p2]]
        e = self.P._base(f"c:{a}->{b}", "connector", 0, 0, 0, 0, -1, None)
        e.update({"fromId": a, "toId": b, "arrowEnd": True, "kind": kind, "points": puntos, "fromPort": fp, "toPort": tp,
                  "routing": "ortogonal"})
        if label:
            e.update({"label": label, "labelStyle": {"size": 30}, "strokeScale": 2})
        return e

    def regreso(self, rojo, destino, label):
        """Del sticky rojo de vuelta a la caja de arriba, por el costado derecho."""
        r, d = self.el(rojo), self.el(destino)
        x1, y1 = r["x"] + r["width"], r["y"] + r["height"] / 2
        x2, y2 = d["x"] + d["width"], d["y"] + d["height"] / 2
        mx = max(x1, x2) + 150
        self.flecha(rojo, destino, "e", "e", label=label, kind="fragil",
                    puntos=[{"x": x1, "y": y1}, {"x": mx, "y": y1}, {"x": mx, "y": y2}, {"x": x2, "y": y2}])

    def panel(self, id_, y, titulo) -> float:
        self.rect(id_, SIDE_X, y, SIDE_W, 10, "#ffffff", LINEA, grosor=3, radio=12, z=1)
        self.txt(f"{id_}:h", SIDE_X + 30, y + 26, SIDE_W - 60, titulo.upper(), 26, 800, MED, "left")
        return y + 26 + 50

    def cierra_panel(self, id_, y0, y1):
        self.el(id_)["height"] = round(y1 - y0, 1)

    def nota(self, id_, x, y, w, texto, color=VER_T, borde=VER_B) -> float:
        return self.caja(id_, x, y, w, texto, fill="#ffffff", stroke=borde, tc=color, tam=21, peso=550, grosor=3, align="left", pad=18)

    # gramática de la llamada
    def fase(self, f, fase, rango=None, y=0):
        self.rect(f"{f}:div", RAIL_X, y, SHEET_W - 2 * RAIL_X, 3, "#c9c7d6", "#c9c7d6", grosor=0, radio=0, z=1)
        ry = y + 40
        self.txt(f"{f}:n", RAIL_X, ry, RAIL_W, NOMBRE_FASE[f], 40, 800, "#3f3f46", "left")
        ry += 66
        chip = chip_de(f, fase)
        cw = len(chip) * 19 + 44
        self.rect(f"{f}:chip", RAIL_X, ry, cw, 50, AZUL, AZUL, grosor=0, radio=4, z=3)
        self.txt(f"{f}:chip:t", RAIL_X + 12, ry + 10, cw - 24, chip, 26, 800, "#1e3a8a")
        ry += 66
        if rango:
            ry += self.txt(f"{f}:rg", RAIL_X, ry, RAIL_W, rango, 24, 500, LOW, "left") + 6
        if txt(fase.get("extra")):
            ry += self.txt(f"{f}:x", RAIL_X, ry, RAIL_W, fase["extra"], 24, 800, MOR, "left")
        return y + 40, ry

    def cadena(self, pref, y, items, w=BOX_W, x=None, gap=46, **kw):
        x = CENTRO - w / 2 if x is None else x
        ids = []
        for i, it in enumerate(items):
            texto, sub = (it, None) if isinstance(it, str) else (it.get("texto") or "", it.get("nota"))
            bid = f"{pref}:q{i}"
            h = self.caja(bid, x, y, w, texto, sub, **kw)
            if ids:
                self.flecha(ids[-1], bid)
            ids.append(bid)
            y += h + gap
        return ids, y - gap

    def semaforo(self, f, y, ultimos, fase, verde_t="VERDE", rojo_t="ROJO", w=520, gap=70):
        xv, xr = CENTRO - w - gap / 2, CENTRO + gap / 2
        hv = self.sticky(f"{f}:v", xv, y, w, fase.get("verde_titulo") or verde_t, fase.get("verde") or "", verde=True)
        hr = self.sticky(f"{f}:r", xr, y, w, fase.get("rojo_titulo") or rojo_t, fase.get("rojo") or "", verde=False)
        for u in (ultimos if isinstance(ultimos, list) else [ultimos]):
            self.flecha(u, f"{f}:v")
            self.flecha(u, f"{f}:r")
        self.verdes[f] = f"{f}:v"
        return y + max(hv, hr)


def columnas(n: int) -> list[tuple[float, float]]:
    if n == 1:
        return [(CENTRO - BOX_W / 2, BOX_W)]
    return [(CENTRO - 40 - CW, CW), (CENTRO + 40, CW)]


def pagina(d: dict) -> Hoja:
    F, PN = d["fases"], d.get("paneles") or {}
    perfiles = d["perfiles"]
    cols = columnas(len(perfiles))
    nombre = f"La llamada de venta · {d['oferta']}" + (" (ejemplo)" if d.get("ejemplo") else "")
    P = Hoja(nombre, columnas=1)
    D = Dibujo(P)

    # rangos de tiempo: salen de los minutos, no se escriben a mano
    rangos, t = {}, 0.0
    for f, m in minutos(d):
        rangos[f] = f"{minuto(t)} – {minuto(t + m)}"
        t += m

    # ══ cabecera y leyenda ══
    Y = 80
    D.rect("cab:t", RAIL_X, Y, 900, 110, "#ebebf0", "#ebebf0", grosor=0, radio=8, z=2)
    D.txt("cab:t:t", RAIL_X + 30, Y + 22, 840, f"LA LLAMADA · {float(d.get('duracion') or t):g} MIN", 58, 800, "#3f3f46")
    nx = RAIL_X + 940
    for i, (nota, fill) in enumerate(zip((d.get("cabecera") or {}).get("notas") or [], (AZUL, "#e9e4ff"))):
        D.rect(f"cab:n{i}", nx, Y + 5, 400, 100, fill, fill, grosor=0, radio=2, z=2)
        tam = 22
        while tam > 15 and alto_txt(nota.upper(), 364, tam, 800) > 80:
            tam -= 1
        D.txt(f"cab:n{i}:t", nx + 18, Y + 20, 364, nota.upper(), tam, 800, TINTA, "left")
        nx += 430
    lx = RAIL_X + 940 + 2 * 430 + 30
    D.txt("ley:h", lx, Y - 4, 590, "CÓMO SE LEE", 20, 800, LOW, "left")
    for i, (lid, f, s, c, t_) in enumerate([("ley:q", "#ffffff", MOR_L, TINTA, "lo que dices"), ("ley:v", VER, VER_B, VER_T, "VERDE = avanzas"),
                                            ("ley:r", ROJ, ROJ_B, ROJ_T, "ROJO = vuelves o reagendas"), ("ley:s", ORO, ORO_B, ORO_T, "⭐ estrella polar")]):
        xx, yy = lx + (i % 2) * 300, Y + 30 + (i // 2) * 52
        D.rect(lid, xx, yy, 280, 42, f, s, grosor=3, radio=6, z=2)
        tam = 19
        while tam > 13 and len(LV.cortar(t_, 260, tam, 750)) > 1:
            tam -= 1
        D.txt(f"{lid}:t", xx + 10, yy + 21 - tam * 1.25 / 2, 260, t_, tam, 750, c)
    Y += 200

    # ══ ANTES ══
    fa = F["antes"]
    fy, ry = D.fase("antes", fa, y=Y)
    lee = fa.get("lee") or "Lee lo que llenó al agendar"
    if len(perfiles) == 1:
        lee = re.sub(r"\s*·\s*¿es A o B\?", "", lee)
    h = D.caja("antes:q0", CENTRO - BOX_W / 2, fy, BOX_W, lee, fa.get("nota"))
    D.entradas["antes"] = "antes:q0"
    fy += h + 50
    fin = fy
    for i, (p, (cx, cw)) in enumerate(zip(perfiles, cols)):
        ha = D.caja(f"antes:av{i}", cx, fy, cw, p["nombre"].upper(), p.get("detalle"), fill=MOR, stroke=MOR, tc="#ffffff", sc="#ece8ff",
                    tam=26, peso=800, stam=20, pad=16)
        D.flecha("antes:q0", f"antes:av{i}")
        hc = 0
        if txt(p.get("le_vendes")):
            hc = 30 + D.caja(f"antes:ch{i}", cx + 40, fy + ha + 30, cw - 80, p["le_vendes"], fill="#ffffff", stroke=MOR_L, tam=22, peso=600,
                             dash=True, grosor=3, pad=14)
        fin = max(fin, fy + ha + hc)
    Y = max(fin, ry) + 90

    # ══ CONEXIÓN + panel «anota literal» ══
    y0 = Y
    fc = F["conexion"]
    fy, ry = D.fase("conexion", fc, rangos["conexion"], y=Y)
    ids, fy = D.cadena("conexion", fy, fc["preguntas"])
    D.entradas["conexion"] = ids[0]
    fy = D.semaforo("conexion", fy + 60, ids[-1], fc, rojo_t="ROJO → REAGENDA")
    an = PN.get("anota") or {}
    sy = D.panel("p:anota", y0 + 40, "Anota literal")
    campos = (an.get("campos") or [])[:6]
    cw3 = (SIDE_W - 60 - 2 * 16) / 3
    for i, lab in enumerate(campos):
        cx, cy = SIDE_X + 30 + (i % 3) * (cw3 + 16), sy + (i // 3) * (96 + 16)
        D.rect(f"p:anota:c{i}", cx, cy, cw3, 96, "#ffffff", LINEA, grosor=3, radio=4, z=3)
        D.txt(f"p:anota:c{i}:t", cx + 12, cy + 10, cw3 - 24, lab, 20, 800, MOR, "left")
    sy += ((len(campos) + 2) // 3) * (96 + 16) + 8
    if txt(an.get("nota")):
        sy += D.nota("p:anota:ok", SIDE_X + 30, sy, SIDE_W - 60, an["nota"]) + 30
    D.cierra_panel("p:anota", y0 + 40, sy)
    Y = max(fy, ry, sy) + 90

    # ══ MARCO ══
    fm = F["marco"]
    fy, ry = D.fase("marco", fm, rangos["marco"], y=Y)
    h = D.caja("marco:q0", CENTRO - 600, fy, 1200, fm.get("texto") or "", tam=26)
    D.entradas["marco"] = "marco:q0"
    fy += h + 50
    ultimos, hs = [], [0]
    for i, (p, (cx, cw)) in enumerate(zip(perfiles, cols)):
        if txt(p.get("marco")):
            hs.append(D.caja(f"marco:p{i}", cx, fy, cw, p["marco"], tam=22, peso=600, dash=True, grosor=3, pad=16))
            D.flecha("marco:q0", f"marco:p{i}")
            ultimos.append(f"marco:p{i}")
    fy += max(hs)
    fy = D.semaforo("marco", fy + 60, ultimos or "marco:q0", fm)
    D.regreso("marco:r", "marco:q0", "vuelves al marco")
    Y = max(fy, ry) + 90

    # ══ PUNTO A + panel «estrella polar» ══
    y0 = Y
    fpa = F["punto_a"]
    fy, ry = D.fase("punto_a", fpa, rangos["punto_a"], y=Y)
    fins, ultimos = [], []
    for i, (p, (cx, cw)) in enumerate(zip(perfiles, cols)):
        ha = D.caja(f"punto_a:p{i}", cx, fy, cw, p["nombre"].upper(), fill=MOR, stroke=MOR, tc="#ffffff", tam=26, peso=800, pad=14)
        qs, yf = D.cadena(f"punto_a:p{i}", fy + ha + 40, [x for x in p["preguntas"] if txt(x)], w=cw, x=cx, tam=24)
        D.flecha(f"punto_a:p{i}", qs[0])
        fins.append(yf)
        ultimos.append(qs[-1])
    D.entradas["punto_a"] = "punto_a:p0"
    fy = max(fins) + 60
    h = D.caja("punto_a:prof", CENTRO - 600, fy, 1200, fpa.get("profundiza") or "", dash=True, tam=25)
    for u in ultimos:
        D.flecha(u, "punto_a:prof")
    fy += h + 40
    D.txt("punto_a:cajas:h", CENTRO - 600, fy, 1200, "SU CAJA: ¿QUÉ LO FRENA?", 20, 800, LOW)
    fy += 36
    chw, hs = 390, []
    for i, cj in enumerate(fpa["cajas"]):
        hs.append(D.caja(f"punto_a:caja{i}", CENTRO - 600 + i * (chw + 15), fy, chw, cj.get("t") or "", cj.get("s"), tc=MOR, tam=22, peso=800,
                         stam=21, dash=True, grosor=3, pad=14))
    fy += max(hs) + 30
    fy = D.semaforo("punto_a", fy + 30, "punto_a:caja1", fpa, rojo_t="ROJO → VUELVE")
    D.regreso("punto_a:r", "punto_a:prof", "vuelve")
    es = PN.get("estrella") or {}
    sy = D.panel("p:estrella", y0 + 40, "⭐ Encontrar la estrella polar")
    for i, pq in enumerate((es.get("preguntas") or [])[:6]):
        D.rect(f"p:e:l{i}", SIDE_X + 30, sy, 220, 58, "#7c6cf0", "#7c6cf0", grosor=0, radio=0, z=3)
        D.txt(f"p:e:l{i}:t", SIDE_X + 40, sy + 17, 200, pq.get("lab") or "", 19, 800, "#ffffff", "left")
        D.rect(f"p:e:q{i}", SIDE_X + 250, sy, SIDE_W - 280, 58, "#ffffff", MOR_L, grosor=3, radio=0, z=3)
        D.txt(f"p:e:q{i}:t", SIDE_X + 266, sy + 14, SIDE_W - 312, pq.get("q") or "", 22, 600, TINTA, "left")
        sy += 58 + 10
    sy += 26
    D.txt("p:e:esc:h", SIDE_X + 30, sy, SIDE_W - 60, "¿CÓMO PROFUNDIZAR?", 20, 800, LOW, "left")
    sy += 38
    escalera, puentes = (es.get("escalera") or [])[:3], es.get("puentes") or []
    prev = None
    for i, pq in enumerate(escalera):
        hh = D.caja(f"p:e:esc{i}", SIDE_X + 30 + i * 30, sy, SIDE_W - 60 - i * 60, pq.get("lab") or "", pq.get("q"), tc=LOW, sc=TINTA,
                    tam=18, peso=800, stam=23, grosor=3, align="left", pad=14)
        if prev:
            D.flecha(prev, f"p:e:esc{i}")
        prev = f"p:e:esc{i}"
        sy += hh
        if i < len(escalera) - 1:
            if i < len(puentes) and txt(puentes[i]):
                D.txt(f"p:e:pu{i}", SIDE_X + SIDE_W / 2 + 20, sy + 10, 380, puentes[i], 21, 750, MOR, "left")
            sy += 50
    sy += 40
    hh = D.caja("p:e:star", SIDE_X + 30, sy, SIDE_W - 60, "⭐ ESTRELLA POLAR", "esto es lo que hace que compre. Anótalo con sus palabras.",
                fill=ORO, stroke=ORO_B, tc=ORO_T, sc="#5c4500", tam=30, peso=800, stam=22, grosor=5)
    if prev:
        D.flecha(prev, "p:e:star")
    sy += hh + 30
    D.cierra_panel("p:estrella", y0 + 40, sy)
    Y = max(fy, ry, sy) + 90

    # ══ PUNTO B ══
    fpb = F["punto_b"]
    fy, ry = D.fase("punto_b", fpb, rangos["punto_b"], y=Y)
    ids, fy = D.cadena("punto_b", fy, fpb["preguntas"])
    D.entradas["punto_b"] = ids[0]
    for i, pq in enumerate(fpb["preguntas"]):
        if isinstance(pq, dict) and pq.get("pausa"):
            u = D.el(ids[i])
            D.rect(f"punto_b:pausa{i}", u["x"] + u["width"] + 24, u["y"] + u["height"] / 2 - 24, 170, 48, "#18181b", "#18181b", grosor=0, radio=4, z=3)
            D.txt(f"punto_b:pausa{i}:t", u["x"] + u["width"] + 34, u["y"] + u["height"] / 2 - 13, 150, "PAUSA 5", 20, 800, "#ffffff")
    fy = D.semaforo("punto_b", fy + 60, ids[-1], fpb, rojo_t="ROJO → VUELVE")
    D.regreso("punto_b:r", "punto_a:prof", "vuelve a punto A")
    Y = max(fy, ry) + 90

    # ══ CHEQUEO ══
    fch = F["chequeo"]
    fy, ry = D.fase("chequeo", fch, rangos["chequeo"], y=Y)
    ids, fy = D.cadena("chequeo", fy, fch["preguntas"], w=1200)
    D.entradas["chequeo"] = ids[0]
    fy = D.semaforo("chequeo", fy + 60, ids[-1], fch)
    Y = max(fy, ry) + 90

    # ══ PITCH ══
    fp = F["pitch"]
    fy, ry = D.fase("pitch", fp, rangos["pitch"], y=Y)
    h = D.caja("pitch:q0", CENTRO - 600, fy, 1200, fp.get("apertura") or "", fp.get("nota"), tam=26)
    D.entradas["pitch"] = "pitch:q0"
    fy += h + 46
    pil = fp["pilares"]
    pw = (1200 - 15 * (len(pil) - 1)) / len(pil)
    hs = []
    for i, pq in enumerate(pil):
        hs.append(D.caja(f"pitch:c{i}", CENTRO - 600 + i * (pw + 15), fy, pw, pq.get("t") or "", pq.get("s"), tc=MOR, sc=TINTA, tam=22, peso=800,
                         stam=21, dash=True, grosor=3, pad=14))
        D.flecha("pitch:q0", f"pitch:c{i}")
    fy += max(hs) + 46
    ids, fy = D.cadena("pitch2", fy, [x for x in (fp.get("prueba"), fp.get("garantia")) if x and txt(x.get("texto"))])
    if ids:
        D.flecha(f"pitch:c{len(pil) // 2}", ids[0])
    D.verdes["pitch"] = ids[-1] if ids else f"pitch:c{len(pil) // 2}"
    Y = max(fy, ry) + 90

    # ══ DUDAS ══
    fd = F["dudas"]
    fy, ry = D.fase("dudas", fd, rangos["dudas"], y=Y)
    ids, fy = D.cadena("dudas", fy, fd["preguntas"])
    D.entradas["dudas"] = ids[0]
    fy = D.semaforo("dudas", fy + 60, ids[-1], fd)
    D.regreso("dudas:r", "punto_a:prof", "vuelve a punto A")
    Y = max(fy, ry) + 90

    # ══ PRECIO + panel «3 objeciones» ══
    y0 = Y
    fpr = F["precio"]
    fy, ry = D.fase("precio", fpr, rangos["precio"], y=Y)
    esc = fpr["escalones"]
    SG = 120
    SW = (FLOW_W - SG * (len(esc) - 1)) / len(esc)
    tams = []
    for e in esc:
        tam = 52
        while tam > 26 and len(LV.cortar(str(e.get("n") or ""), SW - 20, tam, 800)) > 1:
            tam -= 2
        tams.append(tam)
    alt = max(24 + alto_txt(str(e.get("n") or ""), SW - 20, tm, 800) + 22 + alto_txt(e.get("texto") or "", SW - 40, 20, 500) + 24
              for e, tm in zip(esc, tams))
    entre = fpr.get("entre") or []
    for i, (e, tm) in enumerate(zip(esc, tams)):
        x = FLOW_X + i * (SW + SG)
        ultimo = i == len(esc) - 1 and len(esc) > 1
        f, s, c = (ORO, ORO_B, TINTA) if i == 0 else ((MOR, MOR, "#ffffff") if ultimo else ("#ffffff", MOR_L, TINTA))
        D.rect(f"precio:e{i}", x, fy, SW, alt, f, s, grosor=4, radio=6, z=2)
        hn = D.txt(f"precio:e{i}:n", x + 10, fy + 24, SW - 20, str(e.get("n") or ""), tm, 800, c)
        D.txt(f"precio:e{i}:q", x + 20, fy + 24 + hn + 22, SW - 40, e.get("texto") or "", 20, 500, c if c == "#ffffff" else MED)
        if i:
            D.flecha(f"precio:e{i - 1}", f"precio:e{i}", "e", "w")
            if i - 1 < len(entre) and txt(entre[i - 1]):
                hg = alto_txt(entre[i - 1], SG - 12, 19, 700)            # encima de la flecha, sin pisarla
                D.txt(f"precio:g{i}", x - SG + 6, fy + alt / 2 - 14 - hg, SG - 12, entre[i - 1], 19, 700, LOW)
    D.entradas["precio"] = "precio:e0"
    fy += alt + 40
    D.rect("precio:calla", CENTRO - 330, fy, 660, 54, "#18181b", "#18181b", grosor=0, radio=4, z=2)
    D.txt("precio:calla:t", CENTRO - 320, fy + 14, 640, "DESPUÉS DE CADA NÚMERO: TE CALLAS", 22, 800, "#ffffff")
    fy += 54 + 40
    pr = fpr.get("pregunta") or {}
    h = D.caja("precio:q", CENTRO - BOX_W / 2, fy, BOX_W, pr.get("texto") or "«¿En pagos o de contado?»", pr.get("nota"))
    D.flecha(f"precio:e{len(esc) - 1}", "precio:q", "s", "n")
    D.verdes["precio"] = "precio:q"
    fy += h
    ob = PN.get("objeciones") or {}
    sy = D.panel("p:obj", y0 + 40, "Solo hay 3 objeciones")
    for i, o in enumerate(ob.get("lista") or []):
        sy += D.caja(f"p:obj{i}", SIDE_X + 30, sy, SIDE_W - 60, o.get("t") or "", o.get("s"), fill=ROJ, stroke=ROJ, tc=ROJ_T, sc=ROJ_T,
                     tam=23, peso=800, stam=21, grosor=0, align="left", pad=14) + 10
    sy += 6
    if txt(ob.get("miedo")):
        D.rect("p:obj:miedo", SIDE_X + 30, sy, SIDE_W - 60, 52, "#18181b", "#18181b", grosor=0, radio=2, z=3)
        D.txt("p:obj:miedo:t", SIDE_X + 40, sy + 13, SIDE_W - 80, ob["miedo"], 22, 800, "#ffffff")
        sy += 52 + 16
    for i, n in enumerate(ob.get("notas") or []):
        if txt(n):
            sy += D.nota(f"p:obj:ok{i}", SIDE_X + 30, sy, SIDE_W - 60, n) + 12
    if txt(ob.get("limite")):
        sy += D.nota("p:obj:limite", SIDE_X + 30, sy, SIDE_W - 60, ob["limite"], color=ROJ_T, borde=ROJ_B) + 12
    sy += 18
    D.cierra_panel("p:obj", y0 + 40, sy)
    Y = max(fy, ry, sy) + 90

    # ══ COBRO + panel «nunca» ══
    y0 = Y
    fco = F["cobro"]
    fy, ry = D.fase("cobro", fco, rangos["cobro"], y=Y)
    ids, fy = D.cadena("cobro", fy, fco["pasos"])
    D.entradas["cobro"] = ids[0]
    if txt(fco.get("bienvenida")):
        h = D.caja("cobro:fin", CENTRO - 600, fy + 46, 1200, fco["bienvenida"], fill=MOR_S, stroke=MOR, tam=26, grosor=5)
        D.flecha(ids[-1], "cobro:fin")
        fy += 46 + h
    sy = y0 + 40
    if txt(PN.get("nunca")):
        sy = D.panel("p:nunca", y0 + 40, "Nunca")
        sy += D.nota("p:nunca:t", SIDE_X + 30, sy, SIDE_W - 60, PN["nunca"], color=ROJ_T, borde=ROJ_B) + 30
        D.cierra_panel("p:nunca", y0 + 40, sy)
    Y = max(fy, ry, sy) + 100

    # ── el hilo: el verde de cada fase lleva a la siguiente (ANTES se abre en perfiles: no tiene un solo verde) ──
    for a, b in zip(FASES[1:], FASES[2:]):
        if D.verdes.get(a) and D.entradas.get(b):
            D.flecha(D.verdes[a], D.entradas[b])

    # la hoja blanca de fondo: se lee igual en tema claro u oscuro
    D.rect("hoja", 0, 0, SHEET_W, Y, "#ffffff", "#e4e4ea", grosor=3, radio=24, z=-30)
    return P


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="La llamada de venta: tu guion, dibujado en tu Lienzo como un proceso.")
    sub = ap.add_subparsers(dest="orden", required=True)
    for nombre in ("nuevo", "revisar", "lienzo"):
        p = sub.add_parser(nombre)
        p.add_argument("--carpeta")
        if nombre == "nuevo":
            p.add_argument("--oferta")
            p.add_argument("--fecha")
        if nombre == "lienzo":
            p.add_argument("--ensayo", action="store_true")
            p.add_argument("--carpeta-lienzo")
    a = ap.parse_args(argv)
    try:
        c = carpeta_de(a.carpeta)
        if a.orden == "nuevo":
            hoy = dt.date.fromisoformat(a.fecha) if a.fecha else dt.date.today()
            codigo, out = 0, nuevo(c, a.oferta, hoy)
        elif a.orden == "revisar":
            out = revisar(leer_datos(c))
            codigo = 0 if out["ok"] else 2
        else:
            d = leer_datos(c)
            r = revisar(d)
            if not r["ok"]:
                codigo, out = 2, r
            else:
                P = pagina(d)
                res = P.escribir(manifiesto=c / "llamada" / "lienzo.manifiesto.json", ensayo=a.ensayo, carpeta=a.carpeta_lienzo)
                res.pop("capitulos", None)
                out = {"ok": True, "pagina": P.nombre, "faltan": r["faltan"], **res, "avisos": r["avisos"] + list(res.get("avisos") or [])}
                if res.get("bloqueados"):
                    out["candados"] = "Hay partes con candado en la página: pregúntale antes de tocarlas."
                codigo = 0
    except Alto as e:
        codigo, out = 3, {"alto": str(e)}
    except (FileNotFoundError, ValueError, KeyError, TypeError) as e:
        codigo, out = 2, {"error": f"{type(e).__name__}: {e}"}
    print(json.dumps(out, ensure_ascii=False, indent=1))
    return codigo


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
