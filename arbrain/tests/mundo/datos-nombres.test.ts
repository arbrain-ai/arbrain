import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nombreHistorico } from '../../scripts/mundo/nombres-historicos.mjs'
import { AUDITORIA_NOMBRES } from '../../scripts/mundo/auditoria-nombres.mjs'
import { crearComparador, fraseCambio, resumenAnio, UMBRAL_DISTINTO } from '../../scripts/mundo/comparar.mjs'
import * as G from '../../scripts/mundo/geometria.mjs'

// Ronda 2 del nodo DATOS (2 dic 2026): nombre de época, «distinto de hoy» y el resumen por año. Los mismos casos de la
// auditoría los comprueba verificar.mjs sobre los archivos servidos (punto en polígono, año por año).

test(`nombre_epoca: ${AUDITORIA_NOMBRES.length} casos auditados de 1886 a 2019`, () => {
  assert.ok(AUDITORIA_NOMBRES.length >= 40)
  const anios = new Set(AUDITORIA_NOMBRES.map(([a]) => a))
  assert.ok(Math.min(...anios) <= 1890 && Math.max(...anios) >= 2019, 'cubre todo el rango')
  for (const [anio, lugar, , , gwcode, esperado] of AUDITORIA_NOMBRES as [number, string, number, number, number, string][])
    assert.equal(nombreHistorico(gwcode, '?', `${anio}-07-01`).nombre_epoca, esperado, `${anio} ${lugar}`)
})

test('nombre_epoca: los que pidió el crítico y los bordes de fecha', () => {
  const ep = (g: number, f: string) => nombreHistorico(g, '?', f).nombre_epoca
  assert.equal(ep(713, '1950-07-01'), 'República de China (Taiwán)')
  assert.equal(ep(815, '1950-07-01'), 'Estado de Vietnam (Indochina francesa)')
  assert.equal(ep(815, '1949-06-13'), 'Vietnam (Indochina francesa)', 'el Estado de Vietnam nace el 14 jun 1949')
  assert.equal(ep(740, '1952-04-27'), 'Japón (ocupación aliada)')
  assert.equal(ep(740, '1952-04-28'), 'Japón', 'el Tratado de San Francisco entra en vigor el 28 abr 1952')
  assert.equal(ep(800, '1945-09-06'), 'Tailandia')
  assert.equal(ep(800, '1945-09-07'), 'Siam', 'vuelve a llamarse Siam el 7 sep 1945')
  assert.equal(ep(800, '1949-05-11'), 'Tailandia')
  assert.equal(ep(630, '1935-03-20'), 'Persia')
  assert.equal(ep(630, '1935-03-21'), 'Irán')
  assert.equal(ep(780, '1972-05-21'), 'Ceilán')
  assert.equal(ep(490, '1971-10-27'), 'Zaire')
  assert.equal(ep(490, '1997-05-17'), 'República Democrática del Congo')
  // El nombre corto (nombre_es) sigue existiendo y tampoco usa el de hoy en 1954.
  assert.equal(nombreHistorico(815, '?', '1954-07-01').nombre_es, 'Vietnam (en guerra, sin partir)')
  assert.equal(nombreHistorico(816, '?', '1975-07-01').nombre_es, 'Vietnam')
})

type Pt = [number, number]
const cuadro = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]
const rasgo = (gwcode: number, anillo: Pt[]) => ({ geometry: { type: 'Polygon', coordinates: [anillo] }, p: { gwcode } })

test('distinto_de_hoy: no existe hoy, o su forma difiere más del umbral (2 %)', () => {
  assert.equal(UMBRAL_DISTINTO, 0.02)
  const hoy = [rasgo(1, cuadro(0, 0, 10, 10)), rasgo(2, cuadro(10, 0, 20, 10)), rasgo(3, cuadro(20, 0, 21, 1))]
  const comp = crearComparador(hoy)
  assert.deepEqual([comp.comparar(hoy[0]).distinto, comp.comparar(hoy[0]).diferencia], [false, 0], 'la misma geometría: 0 exacto')
  const casiIgual = comp.comparar(rasgo(1, cuadro(0, 0, 10, 10.1)))   // ≈ 1 % más
  assert.equal(casiIgual.distinto, false)
  assert.ok(casiIgual.diferencia > 0.005 && casiIgual.diferencia < 0.02)
  const masGrande = comp.comparar(rasgo(1, cuadro(0, 0, 10, 10.5)))  // ≈ 5 % más
  assert.equal(masGrande.distinto, true)
  const noExiste = comp.comparar(rasgo(99, cuadro(0, 0, 20, 10)))
  assert.deepEqual([noExiste.existe_hoy, noExiste.distinto, noExiste.diferencia], [false, true, 1])
  const suc = comp.sucesores(rasgo(99, cuadro(0, 0, 20, 10)))
  assert.deepEqual(suc.filter(s => s.fraccion_de_hoy >= 0.5).map(s => s.gwcode).sort(), [1, 2])
})

test('frases: quién abarcaba qué, cuánto más o menos y el resumen del año', () => {
  const hoy = [rasgo(1, cuadro(0, 0, 10, 10)), rasgo(2, cuadro(10, 0, 20, 10)), rasgo(3, cuadro(20, 0, 30, 10))]
  const comp = crearComparador(hoy)
  const nombres: Record<number, string> = { 1: 'Uno', 2: 'Dos', 3: 'Tres' }
  const nombreDe = (r: { p: { gwcode: number } }) => nombres[r.p.gwcode]
  const suc = (r: unknown) => comp.sucesores(r)
  const imperio = rasgo(1, cuadro(0, 0, 30, 10))
  assert.equal(fraseCambio(imperio, 'Gran Uno', comp, suc, nombreDe)!.frase, 'Gran Uno abarcaba, además de Uno, lo que hoy son Dos y Tres.')
  const federacion = rasgo(50, cuadro(10, 0, 30, 10))
  assert.equal(fraseCambio(federacion, 'Federación', comp, suc, nombreDe)!.frase, 'Federación abarcaba lo que hoy son Dos y Tres.')
  const colonia = rasgo(60, cuadro(10, 0, 20, 10))
  assert.equal(fraseCambio(colonia, 'Colonia Dos', comp, suc, nombreDe)!.frase, 'Colonia Dos era lo que hoy es Dos.')
  const chico = rasgo(3, cuadro(20, 0, 27, 10))
  assert.equal(fraseCambio(chico, 'Tres', comp, suc, nombreDe)!.frase, 'Tres tenía un 30 % menos de territorio que hoy.')
  assert.equal(fraseCambio(hoy[0], 'Uno', comp, suc, nombreDe), null, 'igual que hoy: sin frase')
  const r = resumenAnio(1950, [
    { r: imperio, nombre: 'Gran Uno', tipo: 'estado' },
  ], { comp, nombreDe, estadosHoy: 3, anioHoy: 2019, notas: ['nota', 'nota'] })
  assert.equal(r.estados, 1)
  assert.equal(r.estados_hoy, 3)
  assert.equal(r.distintos_de_hoy, 1)
  assert.equal(r.titular, 'Gran Uno abarcaba, además de Uno, lo que hoy son Dos y Tres.')
  assert.ok(r.frases.length >= 2 && r.frases.length <= 5)
  assert.deepEqual(r.notas, ['nota'])
  assert.ok(G.areaAproximada(imperio.geometry) > 0)
})
