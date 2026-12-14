"""Pruebas de la llamada de venta (llamada.py): siembra sin inventar, dice qué falta hacer suyo, dibuja las diez
estaciones con su gramática (riel, cajas con flechas, semáforo, perfiles, paneles) y respeta lo que una mano tocó.

    python3 -m unittest discover -s .claude/skills/llamada-de-venta/tests

Datos inventados (references/ejemplo.json y las hojas de abajo): nunca de un cliente real.
"""
import copy
import importlib.util
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

AQUI = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("llamada", AQUI.parent / "scripts" / "llamada.py")
L = importlib.util.module_from_spec(spec)
spec.loader.exec_module(L)
EJEMPLO = json.loads((AQUI.parent / "references" / "ejemplo.json").read_text(encoding="utf-8"))

OFERTA = """# Mi oferta · Taller sin papeles · v1 · 2026-11-30

> Tu taller sin órdenes perdidas en 45 días, o sigo contigo sin costo.

| # | Pieza | Estado |
|---|---|---|
| 1 | Avatar | borrador |
| 10 | Precio | borrador |

## 1 · Avatar
- A quién (industria, tamaño, qué ya logró): dueños de talleres mecánicos con 3 a 8 mecánicos
- Dónde se atoró: las órdenes se pierden en papel
- Quién decide la compra: el dueño, a veces con su socio
- Dónde lo encuentro: sin dato

## 2 · Promesa
- Resultado (qué número de su negocio, de ___ a ___):

## 9 · Garantía
- Nombre: Sigo contigo
- «Si en 45 días pierdes una orden, sigo contigo sin costo, siempre que tú captures cada orden.»

## 10 · Precio
- Mi precio · razón valor / precio: 750 USD al mes; entrada de 300
"""

AVATAR = """# Avatar

## 1. La idea en una frase
Es el dueño de taller que hoy apaga fuegos y quiere un taller que corra sin él.

## 3. Fases
- Empieza: un taller, él en el piso.
- Crece: dos turnos y un jefe de piso.

## 10. Cómo compra
Busca que le ahorren tiempo; su objeción principal: «ya probé un sistema y nadie lo usó».
"""


def correr(*args):
    buf = io.StringIO()
    with redirect_stdout(buf):
        codigo = L.main(list(args))
    return codigo, json.loads(buf.getvalue())


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name) / "mi-negocio"
        self.dir.mkdir()
        self._env = {k: os.environ.get(k) for k in ("ARBRAIN_RAIZ", "MISSION_CONTROL_ORIGIN", "ARBRAIN_PASE_AGENTE")}
        os.environ["ARBRAIN_RAIZ"] = self.tmp.name
        os.environ.pop("MISSION_CONTROL_ORIGIN", None)
        os.environ.pop("ARBRAIN_PASE_AGENTE", None)

    def tearDown(self):
        for k, v in self._env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmp.cleanup()

    def con_ejemplo(self, d=None):
        (self.dir / "llamada.json").write_text(json.dumps(d or EJEMPLO, ensure_ascii=False), encoding="utf-8")


class Sembrar(Base):
    def test_nuevo_lee_la_oferta_y_el_avatar_sin_inventar(self):
        (self.dir / "02-oferta.md").write_text(OFERTA, encoding="utf-8")
        (self.dir / "avatar.md").write_text(AVATAR, encoding="utf-8")
        (self.dir / "voz-del-cliente.json").write_text(json.dumps([{"texto": "¿Y si mis mecánicos no lo usan?", "tipo": "objeción"},
                                                                   {"texto": "me urge", "tipo": "deseo"}]), encoding="utf-8")
        codigo, out = correr("nuevo", "--carpeta", str(self.dir), "--fecha", "2026-12-02")
        self.assertEqual(codigo, 0, out)
        d = json.loads((self.dir / "llamada.json").read_text(encoding="utf-8"))
        self.assertEqual(d["oferta"], "Taller sin papeles")
        o = d["de_tu_oferta"]
        self.assertIn("talleres mecánicos", o["avatar"])
        self.assertNotIn("sin dato", o["avatar"])
        self.assertIn("750 USD al mes", o["precio"])
        self.assertIn("Sigo contigo", o["garantia"])
        self.assertNotIn("promesa", o, "una pieza que solo trae huecos no se siembra")
        self.assertIn("en_corto", o)
        self.assertIn("jefe de piso", d["de_tu_avatar"]["fases"])
        self.assertIn("nadie lo usó", d["de_tu_avatar"]["como_compra"])
        self.assertEqual(d["de_tu_avatar"]["objeciones_oidas"], ["¿Y si mis mecánicos no lo usan?"])
        self.assertTrue(any("promesa" in x for x in out["sin_material"]))
        # el guion nace de fábrica: el precio NO se escribe solo en la hoja (lo decide el dueño al adaptar)
        self.assertEqual(d["fases"]["precio"]["escalones"][0]["n"], L.HUECO)

    def test_nuevo_no_pisa_un_guion_que_ya_existe(self):
        self.con_ejemplo()
        codigo, out = correr("nuevo", "--carpeta", str(self.dir), "--oferta", "Otra")
        self.assertEqual(codigo, 3)
        self.assertIn("alto", out)

    def test_sin_oferta_ni_nombre_pide_el_nombre(self):
        codigo, out = correr("nuevo", "--carpeta", str(self.dir))
        self.assertEqual(codigo, 2)
        self.assertIn("--oferta", out["error"])
        codigo, out = correr("nuevo", "--carpeta", str(self.dir), "--oferta", "Mi servicio")
        self.assertEqual(codigo, 0)
        self.assertTrue(any("02-oferta.md" in x for x in out["sin_material"]))


class Revisar(Base):
    def test_el_ejemplo_esta_completo(self):
        r = L.revisar(EJEMPLO)
        self.assertEqual((r["ok"], r["errores"], r["faltan"], r["avisos"]), (True, [], [], []))
        self.assertEqual(r["minutos"], EJEMPLO["duracion"])

    def test_de_fabrica_dice_que_hacer_suyo(self):
        r = L.revisar(L.fabrica("Mi servicio", L.dt.date(2026, 12, 2)))
        self.assertTrue(r["ok"], "de fábrica se puede dibujar: los huecos se ven como huecos")
        texto = " ".join(r["faltan"])
        for parte in ("perfiles", "cajas", "escalera", "pilares", "prueba", "garantia", "precio", "bienvenida"):
            self.assertIn(parte, texto)

    def test_errores_que_impiden_dibujar(self):
        d = copy.deepcopy(EJEMPLO)
        d["perfiles"] = d["perfiles"] * 2
        d["fases"]["punto_a"]["cajas"] = d["fases"]["punto_a"]["cajas"][:2]
        del d["fases"]["chequeo"]
        r = L.revisar(d)
        self.assertFalse(r["ok"])
        t = " ".join(r["errores"])
        self.assertIn("perfiles", t)
        self.assertIn("cajas", t)
        self.assertIn("fases.chequeo", t)
        self.con_ejemplo(d)
        codigo, _ = correr("lienzo", "--carpeta", str(self.dir), "--ensayo")
        self.assertEqual(codigo, 2)

    def test_minutos_que_no_suman_avisan(self):
        d = copy.deepcopy(EJEMPLO)
        d["fases"]["punto_a"]["min"] = 20
        self.assertTrue(any("suman 52" in a for a in L.revisar(d)["avisos"]))


class Dibujar(Base):
    def setUp(self):
        super().setUp()
        self.P = L.pagina(EJEMPLO)
        self.ids = {e["id"]: e for e in self.P.els}

    def test_las_diez_estaciones_con_su_chip_y_su_rango(self):
        for f in L.FASES:
            self.assertIn(f"{f}:n", self.ids)
            self.assertIn(f"{f}:chip:t", self.ids)
        self.assertEqual(self.ids["conexion:rg"]["text"], "0:00 – 5:00")
        self.assertEqual(self.ids["punto_a:rg"]["text"], "7:00 – 20:00")
        self.assertEqual(self.ids["cobro:rg"]["text"], "36:00 – 45:00")
        self.assertEqual(self.ids["antes:chip:t"]["text"], "90 S")
        ys = [self.ids[f"{f}:n"]["y"] for f in L.FASES]
        self.assertEqual(ys, sorted(ys), "las estaciones van de arriba abajo, en orden")

    def test_gramatica_semaforo_regresos_perfiles_y_paneles(self):
        for f in ("conexion", "marco", "punto_a", "punto_b", "chequeo", "dudas"):
            self.assertIn(f"{f}:v", self.ids)
            self.assertIn(f"{f}:r", self.ids)
        con = [e for e in self.P.els if e["type"] == "connector"]
        regresos = {(c["fromId"], c["toId"]) for c in con if c["kind"] == "fragil"}
        self.assertIn(("marco:r", "marco:q0"), regresos)
        self.assertIn(("punto_b:r", "punto_a:prof"), regresos)
        self.assertIn(("dudas:r", "punto_a:prof"), regresos)
        for i in (0, 1):
            self.assertIn(f"punto_a:p{i}", self.ids)
            self.assertIn(f"antes:av{i}", self.ids)
        self.assertEqual(self.ids["punto_a:p0:t"]["text"], EJEMPLO["perfiles"][0]["nombre"].upper())
        for p in ("p:anota", "p:estrella", "p:obj", "p:nunca"):
            self.assertIn(p, self.ids)
        self.assertIn("p:e:star", self.ids)
        # el hilo: el verde de una estación lleva a la entrada de la siguiente
        pares = {(c["fromId"], c["toId"]) for c in con}
        self.assertIn(("conexion:v", "marco:q0"), pares)
        self.assertIn(("chequeo:v", "pitch:q0"), pares)
        self.assertIn(("dudas:v", "precio:e0"), pares)
        self.assertIn(("precio:q", "cobro:q0"), pares)

    def test_cada_flecha_une_dos_cosas_que_existen_y_nada_se_sale_de_la_hoja(self):
        for e in self.P.els:
            if e["type"] == "connector":
                self.assertIn(e["fromId"], self.ids)
                self.assertIn(e["toId"], self.ids)
            else:
                self.assertGreaterEqual(e["x"], 0, e["id"])
                self.assertLessEqual(e["x"] + e["width"], L.SHEET_W + 1, e["id"])
        hoja = self.ids["hoja"]
        self.assertTrue(all(e["y"] + e["height"] <= hoja["height"] + 1 for e in self.P.els if e["type"] != "connector"))
        # el centro (preguntas) y el costado (paneles) no se pisan
        for e in self.P.els:
            if e["id"].startswith("p:") and e["type"] != "connector":
                self.assertGreaterEqual(e["x"], L.SIDE_X - 1, e["id"])

    def test_un_solo_perfil_es_una_columna(self):
        d = copy.deepcopy(EJEMPLO)
        d["perfiles"] = d["perfiles"][:1]
        P = L.pagina(d)
        ids = {e["id"] for e in P.els}
        self.assertIn("punto_a:p0", ids)
        self.assertNotIn("punto_a:p1", ids)
        lee = next(e for e in P.els if e["id"] == "antes:q0:t")
        self.assertNotIn("A o B", lee["text"])

    def test_el_precio_se_lee_en_un_renglon_y_el_texto_cabe_en_su_caja(self):
        n0 = self.ids["precio:e0:n"]
        self.assertEqual(len(n0["lines"]), 1)
        for e in self.P.els:
            if e["type"] == "text" and e["id"].endswith(":t") and e["id"][:-2] in self.ids:
                caja = self.ids[e["id"][:-2]]
                if caja["type"] == "shape":
                    self.assertLessEqual(e["y"] + e["height"], caja["y"] + caja["height"] + 1, e["id"])


class Escribir(Base):
    def test_fuera_de_la_app_no_escribe(self):
        self.con_ejemplo()
        codigo, out = correr("lienzo", "--carpeta", str(self.dir))
        self.assertEqual((codigo, out["lienzo"]), (0, "sin_app"))
        codigo, out = correr("lienzo", "--carpeta", str(self.dir), "--ensayo")
        self.assertEqual(out["lienzo"], "ensayo")
        self.assertGreater(out["nuevos"], 300)
        self.assertEqual(out["avisos"], [])
        self.assertFalse((self.dir / "llamada" / "lienzo.manifiesto.json").exists())

    def test_respeta_lo_que_movio_una_mano(self):
        P = L.pagina(EJEMPLO)
        previos, _ = P.fusionar([], None)
        previos = copy.deepcopy(previos)
        movido = next(e for e in previos if e["id"] == "marco:q0")
        movido["x"] += 300
        P2 = L.pagina(EJEMPLO)
        els, cuenta = P2.fusionar(previos, None)
        self.assertEqual(cuenta["de_la_mano"], 1)
        self.assertEqual(next(e for e in els if e["id"] == "marco:q0")["x"], movido["x"])

    def test_la_camara_abre_arriba_a_lo_ancho(self):
        cam = L.pagina(EJEMPLO).camara()
        self.assertAlmostEqual(cam["zoom"] * L.SHEET_W, 1400, delta=2)
        self.assertLess(cam["y"], 1500)


if __name__ == "__main__":
    unittest.main()
