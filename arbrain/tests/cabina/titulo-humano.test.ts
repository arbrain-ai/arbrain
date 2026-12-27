import test from 'node:test'
import assert from 'node:assert/strict'
import { esTituloTecnico, nombreDeJuez, tituloHumano, titulosDistintos } from '../../src/features/cabina/panel/titulo-humano'

// 20 dic 2026, Daniel: en la portada del Taller un grupo se titulaba «/model gpt-6.3-astra».
const R = 'Conversación sin título'

test('un comando o una ruta nunca es el título: sale el respaldo', () => {
  for (const t of ['/model gpt-6.3-astra', '  /goal terminar el taller', '', '   ', 'https://ejemplo.test/x', 'src/features/cabina/Taller.tsx', '\\\\ruta', 'arbrain\\src\\lib\\edicion.ts', 'C:\\Users\\Ana\\x.md', 'C:/Users/Ana/x.md']) {
    assert.equal(esTituloTecnico(t), true, t)
    assert.equal(tituloHumano(t, R), R)
  }
  assert.equal(tituloHumano(null, R), R)
  assert.equal(tituloHumano(undefined, R), R)
})

test('un título corto se queda entero y sin puntos suspensivos', () => {
  assert.equal(tituloHumano('Rutas de la caravana', R), 'Rutas de la caravana')
  assert.equal(tituloHumano('Taller · Dirección y rediseño', R), 'Taller · Dirección y rediseño', 'el separador no cuenta como palabra')
  assert.equal(esTituloTecnico('Precio/cupo del lanzamiento'), false, 'una diagonal dentro de una frase no es ruta')
})

test('uno largo se corta en cinco palabras, limpio, y el completo no se toca', () => {
  const largo = 'Arbrain · Manual interactivo del estratega con capturas y voz'
  assert.equal(tituloHumano(largo, R), 'Arbrain · Manual interactivo del estratega…')
  assert.equal(tituloHumano('Cloudroom y Arbrain: Uso, diseño y más cosas', R), 'Cloudroom y Arbrain: Uso, diseño…')
  assert.equal(tituloHumano('uno  dos\ntres cuatro cinco seis', R, 4), 'uno dos tres cuatro…')
})

// Ronda 2 (20 dic 2026): dos títulos distintos no pueden quedar iguales al recortarse.
test('títulos que chocan al recortarse ganan palabras hasta distinguirse; los idénticos no se inventan diferencia', () => {
  const uno = 'Plan de contenido de la semana uno de diciembre', dos = 'Plan de contenido de la semana dos de diciembre'
  assert.equal(tituloHumano(uno, R), tituloHumano(dos, R), 'a cinco palabras chocan')
  const [a, b, c] = titulosDistintos([uno, dos, 'Rediseño del Taller'], R)
  assert.notEqual(a, b)
  assert.match(a, /semana uno/); assert.match(b, /semana dos/)
  assert.equal(c, 'Rediseño del Taller', 'el que no choca no cambia')
  assert.deepEqual(titulosDistintos([uno, uno], R), [tituloHumano(uno, R), tituloHumano(uno, R)])
  assert.deepEqual(titulosDistintos(['/model x', '/goal y'], R), [R, R], 'los técnicos comparten respaldo y no entran en bucle')
  assert.deepEqual(titulosDistintos([], R), [])
})

test('la fila y la ficha solo anuncian el rol del juez una vez', () => {
  for (const nombre of ['Revisión', 'Juez · Revisión']) {
    assert.equal(nombreDeJuez(nombre, 'Juez'), 'Juez · Revisión')
  }
  assert.equal(nombreDeJuez('Juez', 'Juez'), 'Juez')
  assert.equal(nombreDeJuez('Informe · Parte 2', 'Juez'), 'Juez · Informe · Parte 2')
})
