// «Ver en el otro monitor» (20 dic 2026): un video del chat a un panel de otra ventana, sin tocar «Dónde abre Levy» ni el chat.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inputVideo, ofreceOtroMonitor, planVideo, type Entrada } from '../../src/features/chat/lib/video-otro-monitor'

const IZQ = { x: 0, y: 0, ancho: 2560, alto: 1440 }
const DER = { x: 2560, y: 0, ancho: 2560, alto: 1440 }
const RUTA = '/Users/x/Developer/artificial-brain/contenido/Calima-Historia-B.mp4'
const base = (o: Partial<Entrada> = {}): Entrada => ({
  ruta: RUTA, pestanas: [], propia: 'principal', donde: 'izquierda',
  medidas: [{ ventana: 'principal', izquierda: 0 }], monitores: [IZQ, DER], centro: { x: 1280, y: 720 }, ...o,
})

test('solo se ofrece en la app de escritorio, fuera del teléfono, para un video visible', () => {
  assert.equal(ofreceOtroMonitor({ escritorio: true, telefono: false, ver: true, nombre: 'Calima-Historia-B.mp4' }), true)
  assert.equal(ofreceOtroMonitor({ escritorio: true, telefono: false, ver: true, nombre: 'toma.MOV' }), true)
  assert.equal(ofreceOtroMonitor({ escritorio: false, telefono: false, ver: true, nombre: 'a.mp4' }), false, 'navegador: no')
  assert.equal(ofreceOtroMonitor({ escritorio: true, telefono: true, ver: true, nombre: 'a.mp4' }), false, 'teléfono: no')
  assert.equal(ofreceOtroMonitor({ escritorio: true, telefono: false, ver: false, nombre: 'a.mp4' }), false, 'solo descarga: no')
  assert.equal(ofreceOtroMonitor({ escritorio: true, telefono: false, ver: true, nombre: 'guion.pdf' }), false, 'no video: no')
})

test('dos monitores y ventana aparte abierta: va a esa ventana (no abre otra)', () => {
  const p = planVideo(base({ centro: { x: 3800, y: 720 }, donde: 'izquierda', medidas: [{ ventana: 'principal', izquierda: 2560 }, { ventana: 'ventana-1', izquierda: 0 }] }))
  assert.deepEqual(p, { tipo: 'ventana', ventana: 'ventana-1' })
})

test('«Dónde abre Levy» apunta a la ventana del chat: igual usa la ventana aparte, sin cambiar el ajuste', () => {
  const p = planVideo(base({ donde: 'principal', medidas: [{ ventana: 'principal', izquierda: 0 }, { ventana: 'ventana-2', izquierda: 2560 }] }))
  assert.deepEqual(p, { tipo: 'ventana', ventana: 'ventana-2' })
})

test('con varias ventanas aparte, manda la que marca «Dónde abre Levy»', () => {
  const p = planVideo(base({ donde: 'derecha', medidas: [{ ventana: 'principal', izquierda: 0 }, { ventana: 'ventana-1', izquierda: 1000 }, { ventana: 'ventana-3', izquierda: 3000 }] }))
  assert.deepEqual(p, { tipo: 'ventana', ventana: 'ventana-3' })
})

test('dos monitores y solo la principal: ventana nueva en el monitor que NO tiene el chat', () => {
  assert.deepEqual(planVideo(base()), { tipo: 'nueva', punto: { x: 2660, y: 60 }, tamano: { ancho: 2560, alto: 1440 } })
  assert.deepEqual(planVideo(base({ centro: { x: 3800, y: 700 } })), { tipo: 'nueva', punto: { x: 100, y: 60 }, tamano: { ancho: 2560, alto: 1440 } })
})

test('un solo monitor: se queda en el panel de al lado del chat (no tapa la conversación)', () => {
  assert.deepEqual(planVideo(base({ monitores: [IZQ] })), { tipo: 'aqui', motivo: 'un-monitor' })
})

test('sin poder leer los monitores: panel de al lado, nada se pierde', () => {
  assert.deepEqual(planVideo(base({ monitores: null, centro: null })), { tipo: 'aqui', motivo: 'sin-monitores' })
})

test('el video ya está en una pestaña: se trae esa tal cual (sin duplicar ni reemplazar lo que suena)', () => {
  const pestanas = [{ id: 'mano-documento-a', input: { vista: 'documento' as const, ruta: RUTA + '/' } }, { id: 'otro', input: { vista: 'documento' as const, ruta: '/x/otro.mp4' } }]
  assert.deepEqual(planVideo(base({ pestanas, medidas: [{ ventana: 'principal', izquierda: 0 }, { ventana: 'ventana-1', izquierda: 2560 }] })), { tipo: 'traer', id: 'mano-documento-a' })
})

test('la pestaña es la del visor único (documento) y sigue desde el segundo que sonaba en el chat', () => {
  assert.deepEqual(inputVideo(RUTA, 'Calima-Historia-B.mp4', 42.5), { vista: 'documento', ruta: RUTA, titulo: 'Calima-Historia-B.mp4', tiempo: 42.5 })
  assert.deepEqual(inputVideo(RUTA, 'Calima-Historia-B.mp4'), { vista: 'documento', ruta: RUTA, titulo: 'Calima-Historia-B.mp4' })
  assert.equal('explorador' in inputVideo(RUTA, 'a.mp4', 0), false, 'no es vista previa del explorador: el siguiente clic no la reemplaza')
})

test('una ventana sobre el chat no es el otro monitor y un monitor único queda en el panel', () => {
  const medidas = [{ ventana: 'ventana-1', izquierda: 10, centro: { x: 600, y: 320 } }]
  assert.equal(planVideo(base({ medidas })).tipo, 'nueva')
  assert.equal(planVideo(base({ medidas, monitores: [IZQ] })).tipo, 'aqui')
  assert.equal(planVideo(base({ medidas, monitores: [IZQ, IZQ] })).tipo, 'aqui')
})
test('monitores apilados, principal abajo y preferencia de ventana entre las candidatas', () => {
  const medidas = [{ ventana: 'ventana-2', izquierda: 10, centro: { x: 600, y: -320 } }]
  assert.deepEqual(planVideo(base({ medidas, monitores: [IZQ, { ...IZQ, y: -1440 }] })), { tipo: 'ventana', ventana: 'ventana-2' })
})
test('la misma película abierta con ruta relativa no se recarga al dar la absoluta', () => {
  assert.deepEqual(planVideo(base({ pestanas: [{ id: 'una', input: inputVideo('contenido/Calima-Historia-B.mp4', 'Película') }] })), { tipo: 'traer', id: 'una' })
})
