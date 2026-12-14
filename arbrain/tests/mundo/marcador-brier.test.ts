// El marcador (etapa 2 del modelo del mundo, CONTRATO etapa 2 §4): el Brier y el log-score de la vista son los MISMOS que los
// de motor/calificar.py del laboratorio. Cada escenario de resoluciones simuladas se califica dos veces, con modelo.ts y con
// calificar.py corriendo de verdad (python3) en una carpeta temporal; nunca en el laboratorio real.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  armarMarcador, calificar, CONDICIONES, diasEntre, etiquetasDeEntrega, fechaCorta, leerCsv, porcentaje, prediccionesDe, resolucionesDe,
  resultadoDe, type Calificacion,
} from '../../src/features/mundo/marcador/modelo'
import { dirLab } from '../../src/features/mundo/marcador/lab.mjs'

/** motor/calificar.py de la fase 1, verbatim (si el laboratorio está en esta máquina, una prueba vigila que no se separe). */
const CALIFICAR_PY = `"""Califica PREDICCIONES.csv contra RESOLUCIONES.csv y escribe la tabla de Brier.

RESOLUCIONES.csv (se llena a mano conforme resuelvan los mercados): id,resultado,fecha,fuente
  resultado = 1 (SÍ), 0 (NO) o vacío (pendiente); "anulada" excluye la pregunta.
PREDICCIONES.csv NO se edita nunca (está sellado en git).
Uso: python3 motor/calificar.py  -> imprime Brier y log-score por condición y escribe motor/marcador.json
"""
import csv, json, math, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
pred = {r["id"]: r for r in csv.DictReader(open(R / "PREDICCIONES.csv", encoding="utf-8"))}
res = {r["id"]: r for r in csv.DictReader(open(R / "RESOLUCIONES.csv", encoding="utf-8"))}
conds = ["mercado", "modelo_directo", "simulacion"]
filas, tot = [], {c: [] for c in conds}
for pid, p in pred.items():
    r = res.get(pid, {}).get("resultado", "").strip()
    if r not in ("0", "1"):
        continue
    y = int(r)
    fila = {"id": pid, "resultado": y}
    for c in conds:
        q = float(p[c]); b = (q - y) ** 2
        fila[c] = round(b, 4); tot[c].append((b, -math.log(max(1e-6, q if y else 1 - q))))
    filas.append(fila)
out = {"resueltas": len(filas), "por_pregunta": filas,
       "brier_promedio": {c: round(sum(b for b, _ in v) / len(v), 4) if v else None for c, v in tot.items()},
       "log_promedio": {c: round(sum(l for _, l in v) / len(v), 4) if v else None for c, v in tot.items()}}
(R / "motor/marcador.json").write_text(json.dumps(out, indent=1))
print(json.dumps(out, indent=1))
`

// Predicciones sintéticas con lo difícil: comillas con comas, probabilidades en 0 y en 1 (el log-score se recorta en 1e-6).
const ENC = 'id,pregunta,pregunta_original,fecha_resolucion,teatro,actores,mercado,modelo_directo,simulacion,sim_k,sim_n,sim_frecuencia,directo_muestras,mercado_bid,mercado_ask,mercado_volumen_usd,mercado_liquidez_baja,url_mercado,mercado_capturado_utc'
const PRED_SINTETICA = [ENC,
  'X01,"¿Pasa A, o B?","A or B, by Dec 31?",2026-12-31,Teatro uno,a;b,0.785,0.806,0.7857,5,6,0.8333,0.8;0.83,0.78,0.79,100,0,https://ejemplo.invalid/x01,2026-12-02T16:29:50+00:00',
  'X02,¿Pasa C?,C?,2026-12-31,Teatro dos,c,0.161,0.092,0.0714,0,6,0.0,0.1,0.15,0.16,100,0,https://ejemplo.invalid/x02,2026-12-02T16:29:50+00:00',
  'X03,¿Pasa D?,D?,2027-03-31,Teatro dos,d,0.41,0.184,0.0714,0,6,0.0,0.2,0.4,0.42,100,0,https://ejemplo.invalid/x03,2026-12-02T16:29:50+00:00',
  'X04,¿Pasa E?,E?,2027-03-31,Teatro tres,e,0.87,0.674,0.5,3,6,0.5,0.8,0.86,0.88,100,0,https://ejemplo.invalid/x04,2026-12-02T16:29:50+00:00',
  'X05,¿Pasa F?,F?,2027-06-30,Teatro tres,f,0,1,0.0435,0,6,0.0,1,0,0.01,100,1,https://ejemplo.invalid/x05,2026-12-02T16:29:50+00:00',
  'X06,¿Pasa G?,G?,2027-06-30,Teatro tres,g,1,0.02,0.55,3,6,0.5,0.02,0.99,1,100,1,https://ejemplo.invalid/x06,2026-12-02T16:29:50+00:00',
].join('\n') + '\n'

const resol = (filas: Array<[string, string]>) => ['id,resultado,fecha,fuente', ...filas.map(([id, r]) => `${id},${r},${r ? '2027-01-01' : ''},https://ejemplo.invalid/${id}`)].join('\n') + '\n'

const ESCENARIOS_SINTETICOS: Array<[string, string]>[] = [
  [['X01', ''], ['X02', ''], ['X03', ''], ['X04', ''], ['X05', ''], ['X06', '']],
  [['X01', '1'], ['X02', '0'], ['X03', ''], ['X04', ''], ['X05', ''], ['X06', '']],
  [['X01', '0'], ['X02', '1'], ['X03', 'anulada'], ['X04', ' 1 '], ['X05', 'quizá'], ['X06', '']],
  [['X01', '1'], ['X02', '1'], ['X03', '0'], ['X04', '0'], ['X05', '1'], ['X06', '0']],
  [['X05', '0'], ['X06', '1']],
]

const hayPython = (() => { try { execFileSync('python3', ['-c', 'print(1)'], { stdio: 'ignore' }); return true } catch { return false } })()

/** Corre calificar.py de verdad sobre una copia temporal y devuelve su marcador.json. */
function calificarPy(pred: string, res: string): Calificacion {
  const dir = mkdtempSync(path.join(tmpdir(), 'marcador-brier-'))
  try {
    mkdirSync(path.join(dir, 'motor'))
    writeFileSync(path.join(dir, 'motor/calificar.py'), CALIFICAR_PY)
    writeFileSync(path.join(dir, 'PREDICCIONES.csv'), pred)
    writeFileSync(path.join(dir, 'RESOLUCIONES.csv'), res)
    execFileSync('python3', ['-I', path.join(dir, 'motor/calificar.py')], { cwd: dir, stdio: 'ignore' })
    return JSON.parse(readFileSync(path.join(dir, 'motor/marcador.json'), 'utf8')) as Calificacion
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

/** La vista y calificar.py, número por número. Los exactos de modelo.ts redondeados a 4 deben caer en el de Python. */
function igualACalificarPy(pred: string, res: string, etiqueta: string) {
  const py = calificarPy(pred, res)
  const { predicciones } = prediccionesDe(leerCsv(pred))
  const resoluciones = resolucionesDe(leerCsv(res))
  const js = calificar(predicciones, resoluciones)
  const exacto = calificar(predicciones, resoluciones, { redondear: false })
  assert.equal(js.resueltas, py.resueltas, `${etiqueta}: resueltas`)
  assert.deepEqual(js.por_pregunta.map(f => [f.id, f.resultado]), py.por_pregunta.map(f => [f.id, f.resultado]), `${etiqueta}: qué preguntas cuentan`)
  for (const [k, f] of py.por_pregunta.entries()) for (const c of CONDICIONES) assert.ok(Math.abs(js.por_pregunta[k][c] - f[c]) < 1e-9 + 1e-4, `${etiqueta}: Brier de ${f.id}/${c}`)
  for (const c of CONDICIONES) {
    for (const campo of ['brier_promedio', 'log_promedio'] as const) {
      const a = py[campo][c], b = exacto[campo][c]
      if (a == null) { assert.equal(b, null, `${etiqueta}: ${campo}.${c} debe ser null`); continue }
      assert.ok(b != null && Math.abs(b - a) <= 5e-5 + 1e-12, `${etiqueta}: ${campo}.${c} ${b} vs calificar.py ${a}`)
      assert.ok(Math.abs(js[campo][c]! - a) < 1e-9 + 1e-4, `${etiqueta}: ${campo}.${c} redondeado`)
    }
  }
  return { py, js }
}

test('el Brier y el log-score de la vista son los de calificar.py (resoluciones simuladas, datos sintéticos)', { skip: !hayPython && 'sin python3' }, () => {
  for (const [k, esc] of ESCENARIOS_SINTETICOS.entries()) igualACalificarPy(PRED_SINTETICA, resol(esc), `escenario ${k}`)
  // Un caso a mano: X01 = SÍ con 0.785 → (0.785 − 1)² = 0.046225; X02 = NO con 0.161 → 0.025921.
  const { py } = igualACalificarPy(PRED_SINTETICA, resol(ESCENARIOS_SINTETICOS[1]), 'a mano')
  assert.equal(py.brier_promedio.mercado, Math.round(((0.215 ** 2 + 0.161 ** 2) / 2) * 1e4) / 1e4)
})

test('con las predicciones selladas de la fase 1 (si el laboratorio está en esta máquina), mismo puntaje que calificar.py', { skip: (!hayPython && 'sin python3') || (!existsSync(path.join(dirLab(), 'PREDICCIONES.csv')) && 'sin laboratorio') }, () => {
  const lab = dirLab()
  // calificar.py del laboratorio no se ha separado de la copia de esta prueba.
  assert.equal(readFileSync(path.join(lab, 'motor/calificar.py'), 'utf8'), CALIFICAR_PY, 'motor/calificar.py cambió: actualiza modelo.ts y esta prueba')
  const pred = readFileSync(path.join(lab, 'PREDICCIONES.csv'), 'utf8')
  const ids = prediccionesDe(leerCsv(pred)).predicciones.map(p => p.id)
  assert.equal(ids.length, 14)
  // Tres cortes simulados: el 31 dic, el 31 mar y el final, con una anulada.
  const esc = [
    ids.map((id, i): [string, string] => [id, i < 2 ? (i === 0 ? '1' : '0') : '']),
    ids.map((id, i): [string, string] => [id, i < 8 ? ['1', '0', '0', '0', '1', '1', 'anulada', '0'][i] : '']),
    ids.map((id, i): [string, string] => [id, ['1', '0', '0', '0', '1', '1', 'anulada', '0', '0', '0', '0', '1', '0', '0'][i]]),
  ]
  for (const [k, e] of esc.entries()) igualACalificarPy(pred, resol(e), `fase 1, corte ${k + 1}`)
})

test('leerCsv lee como csv.DictReader: comillas, comas dentro, fila final sin salto', () => {
  const f = leerCsv('id,pregunta,x\nP1,"¿Uno, dos?",3\nP2,"Con ""comillas""",\nP3,c,9')
  assert.deepEqual(f, [{ id: 'P1', pregunta: '¿Uno, dos?', x: '3' }, { id: 'P2', pregunta: 'Con "comillas"', x: '' }, { id: 'P3', pregunta: 'c', x: '9' }])
  assert.deepEqual(leerCsv('﻿id,r\r\nA,1\r\n'), [{ id: 'A', r: '1' }])
  assert.equal(resultadoDe(' 1 '), 1); assert.equal(resultadoDe('0'), 0); assert.equal(resultadoDe('Anulada'), 'anulada')
  assert.equal(resultadoDe(''), null); assert.equal(resultadoDe('quizá'), null)
})

test('una predicción sin probabilidad válida no se inventa: queda fuera y se dice', () => {
  const { predicciones, errores } = prediccionesDe(leerCsv(`${ENC}\nY1,¿?,?,2027-01-01,T,a,,0.2,0.3,0,6,0,,,,,0,u,\nY2,¿?,?,2027-01-01,T,a,0.1,1.2,0.3,0,6,0,,,,,0,u,\n`))
  assert.equal(predicciones.length, 0)
  assert.equal(errores.length, 2)
})

test('armarMarcador: quién va ganando, el empate, el ruido, lo que falta y la próxima fecha', () => {
  const { predicciones } = prediccionesDe(leerCsv(PRED_SINTETICA))
  // Sin resoluciones: nadie va ganando y la próxima fecha es la primera.
  const vacio = armarMarcador({ predicciones, resoluciones: new Map(), hoy: '2026-12-02' })
  assert.equal(vacio.resueltas, 0)
  assert.deepEqual(vacio.lider, [])
  assert.equal(vacio.ventaja, null)
  assert.ok(vacio.ruido)
  assert.deepEqual(vacio.proxima, { fecha: '2026-12-31', ids: ['X01', 'X02'], dias: 29 })
  assert.deepEqual(vacio.cortes.map(c => [c.fecha, c.ids.length, c.acumuladas, c.proximo]), [['2026-12-31', 2, 2, true], ['2027-03-31', 2, 4, false], ['2027-06-30', 2, 6, false]])
  assert.equal(vacio.filas[0].dias, 29)
  assert.ok(Math.abs(vacio.promedio.mercado! - (0.785 + 0.161 + 0.41 + 0.87 + 0 + 1) / 6) < 1e-12)

  // Dos resueltas: X01 SÍ, X02 NO. Brier: mercado 0.0359, directo 0.0230, simulación 0.0255 → gana la IA directa, pero es ruido.
  const dos = armarMarcador({ predicciones, resoluciones: resolucionesDe(leerCsv(resol(ESCENARIOS_SINTETICOS[1]))), hoy: '2027-01-02' })
  assert.equal(dos.resueltas, 2)
  assert.deepEqual(dos.lider, ['modelo_directo'])
  assert.deepEqual(dos.orden, ['modelo_directo', 'simulacion', 'mercado'])
  assert.ok(dos.ruido, 'con 2 resueltas todavía es ruido')
  assert.deepEqual(dos.proxima, { fecha: '2027-03-31', ids: ['X03', 'X04'], dias: 88 })
  assert.deepEqual(dos.filas[0].mejores, ['modelo_directo'])
  assert.equal(dos.filas[0].dias, null)
  assert.deepEqual(dos.cortes[0], { fecha: '2026-12-31', ids: ['X01', 'X02'], acumuladas: 2, resueltas: 2, pasado: true, proximo: false })

  // Los extremos: X05 y X06 en NO. El mercado dijo 0 y 1 (0 y 1 de Brier), la IA directa 1 y 0.02; gana la simulación.
  const extremos = armarMarcador({ predicciones: predicciones.filter(p => p.id === 'X05' || p.id === 'X06'), resoluciones: resolucionesDe(leerCsv(resol([['X05', '0'], ['X06', '0']]))), hoy: '2027-07-02' })
  assert.equal(extremos.brier.mercado, 0.5)
  assert.equal(extremos.brier.modelo_directo, 0.5002)
  assert.deepEqual(extremos.lider, ['simulacion'])
  assert.equal(extremos.proxima, null)

  // Empate exacto: mercado e IA directa dijeron lo mismo; las dos van primero y la ventaja es sobre la tercera.
  const empate = armarMarcador({ predicciones: prediccionesDe(leerCsv(`${ENC}\nT1,¿?,?,2026-12-31,T,a,0.2,0.2,0.9,0,6,0,,,,,0,u,\n`)).predicciones, resoluciones: resolucionesDe(leerCsv(resol([['T1', '0']]))), hoy: '2027-01-02' })
  assert.deepEqual(empate.lider, ['mercado', 'modelo_directo'])
  assert.ok(Math.abs(empate.ventaja! - (0.81 - 0.04)) < 1e-12)

  // Las anuladas no cuentan, pero tampoco quedan como pendientes.
  const anulada = armarMarcador({ predicciones, resoluciones: resolucionesDe(leerCsv(resol(ESCENARIOS_SINTETICOS[2]))), hoy: '2027-04-02' })
  assert.equal(anulada.anuladas, 1)
  assert.equal(anulada.resueltas, 3)
  assert.equal(anulada.pendientes, 2)
  assert.deepEqual(anulada.filas.find(f => f.id === 'X03')!.brier, null)

  // Lo que la rutina dejó para revisar a mano se ve en la fila.
  const rev = armarMarcador({ predicciones, resoluciones: new Map(), hoy: '2027-01-02', revision: { revisado: '2027-01-02T13:15:00Z', preguntas: { X01: { estado: 'revisar', detalle: 'El criterio cambió.' } } } })
  assert.equal(rev.filas[0].revision, 'El criterio cambió.')
  assert.equal(rev.filas[0].dias, -2)
  // La pregunta en revisión no es «la próxima calificación»: su hermana del mismo día sí, porque espera al mercado.
  assert.deepEqual(rev.proxima, { fecha: '2026-12-31', ids: ['X02'], dias: -2 })
  const todas = armarMarcador({ predicciones: predicciones.slice(0, 1), resoluciones: new Map(), hoy: '2027-01-02', revision: { revisado: '2027-01-02T13:15:00Z', preguntas: { X01: { estado: 'revisar', detalle: 'x' } } } })
  assert.deepEqual(todas.proxima, { fecha: '2026-12-31', ids: ['X01'], dias: -2 }, 'si solo queda la de revisión, se muestra')
})

test('las etiquetas cortas salen de la tabla de ENTREGA.md; sin tabla, la pregunta completa', () => {
  const md = '| ID | Pregunta (fecha) | Mercado |\n|---|---|---|\n| P01 | Sigue el alto el fuego Israel–Irán (31 dic) | 78.5% |\n| P08 | Petróleo WTI > US$147.27 (31 mar) | 10.5% |\n\n| P01 | 31 dic | 0.046 / 0.616 |\n'
  assert.deepEqual(etiquetasDeEntrega(md), { P01: 'Sigue el alto el fuego Israel–Irán', P08: 'Petróleo WTI > US$147.27' })
  const { predicciones } = prediccionesDe(leerCsv(PRED_SINTETICA))
  assert.equal(armarMarcador({ predicciones, resoluciones: new Map(), hoy: '2026-12-02', etiquetas: {} }).filas[1].etiqueta, '¿Pasa C?')
})

test('formato: fechas, porcentajes y días', () => {
  assert.equal(fechaCorta('2026-12-31'), '31 dic')
  assert.equal(fechaCorta('2027-03-31', true), '31 mar 2027')
  assert.equal(porcentaje(0.785), '78.5 %')
  assert.equal(porcentaje(0.55), '55 %')
  assert.equal(porcentaje(0.0714), '7.1 %')
  assert.equal(diasEntre('2026-12-02', '2026-12-31'), 29)
  assert.equal(diasEntre('2027-03-01', '2027-03-31'), 30)
})
