// Videos en el teléfono (30 nov 2026, Daniel desde el iPhone: «con los videos en horizontal … no tenía barra como en YouTube para
// mover el video al minuto que quiera o expandir con la vista horizontal»). Todo video que se abre en la app pasa por el
// reproductor de Arbrain (VisorVideo): barra para saltar con el dedo, tiempo, velocidad y pantalla completa nativa que gira.
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { altoDeEscenario, proporcionVideo, viaPantallaCompleta } from '../../src/features/cabina/documento/medio'

const raiz = join(__dirname, '..', '..')
const leer = (r: string) => readFileSync(join(raiz, r), 'utf8')

test('proporción: manda la sonda; sin ella, lo que mide el propio video; sin nada, 16:9', () => {
  assert.equal(proporcionVideo({ ancho: 1080, alto: 1920 }, { ancho: 1920, alto: 1080 }), 1080 / 1920)
  assert.equal(proporcionVideo(null, { ancho: 1920, alto: 1080 }), 1920 / 1080)
  assert.equal(proporcionVideo({ ancho: null, alto: null }, { ancho: 720, alto: 1280 }), 720 / 1280)
  assert.equal(proporcionVideo(undefined, { ancho: 0, alto: 0 }), 16 / 9)
  assert.equal(proporcionVideo(), 16 / 9)
})

test('un horizontal en el iPhone vertical cabe completo a lo ancho (sin girar el teléfono)', () => {
  // 390 de ancho, menos márgenes: el escenario mide lo que pide un 16:9 a ese ancho, no más (sin recorte ni franjas enormes).
  const hueco = 358, p = proporcionVideo(null, { ancho: 1920, alto: 1080 })
  const alto = altoDeEscenario({ grande: false, vertical: false, altoVentana: 844, zoom: 1, hueco, proporciones: [p] })
  assert.ok(Math.abs(alto - hueco / p) <= 1, `alto ${alto}, un 16:9 a ${hueco} px pide ${hueco / p}`)
})

test('en el teléfono la pantalla completa es la nativa del video (la única que gira a horizontal en iOS)', () => {
  assert.equal(viaPantallaCompleta({ elemento: false, tactil: true, videoNativo: true }), 'video')
  assert.equal(viaPantallaCompleta({ elemento: true, tactil: true, videoNativo: true }), 'video')
  assert.equal(viaPantallaCompleta({ elemento: true, tactil: false, videoNativo: true }), 'elemento')
})

test('VisorVideo: barra arrastrable, tiempo actual / total, play, velocidad y pantalla completa a la vista', () => {
  const s = leer('src/features/cabina/vistas/visor/VisorVideo.tsx')
  assert.match(s, /role="slider" aria-label=\{tr\('Posición'\)\}/)
  assert.match(s, /onPointerDown=\{alBajar\} onPointerMove=\{alMover\}/)
  assert.match(s, /formatoTiempo\(t\)\}<\/b><i> \/ \{formatoTiempo\(dur\)\}/)
  assert.match(s, /<BotonVelocidad /)
  assert.match(s, /webkitEnterFullscreen!\(\)/)
  // `llenar`: ocupa la caja que lo contiene (visor de archivos del chat) en vez de calcular su alto con la ventana.
  assert.match(s, /pantalla \|\| llenar \|\| anchoEscena <= 0 \? undefined/)
  assert.match(leer('src/features/cabina/vistas/visor/visor.module.css'), /\.video\[data-llenar\] \.escena \{ flex: 0 1 auto;[^}]*aspect-ratio: var\(--proporcion/)
})

test('el visor de archivos del chat reproduce el video con el reproductor de Arbrain, a pantalla entera', () => {
  const s = leer('src/features/chat/components/VisorArchivo.tsx')
  assert.match(s, /tipo === 'video' \? \([\s\S]*?<Suspense fallback=\{null\}><VisorVideo versiones=\{\[\{ ruta: url, archivo: nombre, url, descarga \}\]\} clave=\{url\} llenar \/><\/Suspense>/)
  assert.doesNotMatch(s, /<video [^>]*controls/)
  // La franja del gesto «volver» (24 px) no se come el inicio de la barra ni el play.
  assert.match(leer('src/features/cabina/vistas/visor/visor.module.css'), /\.video\[data-llenar\] \{[^}]*padding: 8px max\(26px/)
})

test('la barra no deja que el dedo desplace la página mientras se arrastra', () => {
  assert.match(leer('src/features/cabina/vistas/visor/visor.module.css'), /\.barraTiempo \{[^}]*touch-action: none;/)
})

test('«Ver resultados» reproduce los videos con el reproductor de Arbrain, no con el <video controls> pelón', () => {
  const s = leer('src/features/cabina/panel/VisorResultados.tsx')
  assert.match(s, /x\.clase === 'video' && <div className=\{v\.reproductor\}><VisorVideo /)
  assert.doesNotMatch(s, /<video [^>]*controls/)
})
