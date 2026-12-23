import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { iconoPropio, TEMAS, temaDelNombre } from '../../src/features/cabina/panel/iconos-pestana'
import { parseMostrar } from '../../src/features/cabina/model'

test('el nombre dice el ícono', () => {
  const casos: Record<string, string | null> = {
    'Plan de estratega · Hoy': 'bandera', 'Mi juego, mi vida · Anverso y reverso': 'velero', 'Anatomía · El chip': 'chip', 'El Vehículo · Diagrama vivo': 'auto',
    'Mi mapa v19 · Capas y NOVA': 'mapa', 'Supernova · Cinco estilos': 'orbita', 'Cabina · Propuesta': 'trato', 'B · Mi vida': 'brote', 'A · Lienzo libre': null,
    'guion_del-video.md': 'claqueta', 'Planta.pdf': null,
  }
  for (const [nombre, tema] of Object.entries(casos)) assert.equal(temaDelNombre(nombre), tema, nombre)
})

test('manda el elegido, luego el nombre, luego la clase de archivo', () => {
  const doc = (ruta: string, icono?: string) => iconoPropio({ vista: 'documento', ruta, icono })?.clave
  assert.equal(doc('x/Plan.pdf', 'chip'), 'chip')
  assert.equal(doc('x/Plan.pdf', 'inventado'), 'bandera')
  assert.equal(doc('x/abc.xlsx'), 'tipo:xlsx')
  assert.equal(doc('x/abc.pdf'), 'documento')
  assert.equal(iconoPropio({ vista: 'lienzo', paginaId: 'p' })?.clave, 'lienzo')
  assert.equal(iconoPropio({ vista: 'salud', icono: 'chip' }), null)
})

test('cada ícono del catálogo es distinto y la invocación solo acepta un nombre limpio', () => {
  const l = Object.values(TEMAS)
  assert.equal(new Set(l.map(t => t.icono)).size, l.length)
  assert.equal(parseMostrar('{"vista":"documento","ruta":"a.md","icono":"chip"}')?.icono, 'chip')
  assert.equal(parseMostrar('{"vista":"documento","ruta":"a.md","icono":"<b>"}')?.icono, undefined)
  assert.equal(parseMostrar('{"vista":"salud","icono":"chip"}')?.icono, undefined)
})
