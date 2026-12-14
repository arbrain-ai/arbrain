// Autoguardado del documento (7 dic 2026, Daniel: «prefiero autoguardado en lugar de un botón, un botón para cambiar entre
// vistas del markdown simple, en preview no edito en el raw sí»).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { anteDisco, crearRebote, estadoGuardado, ESPERA_AUTOGUARDADO_MS } from '../../src/features/cabina/documento/autoguardado'

/** Reloj de mentira: `avanzar(ms)` dispara lo que venza. */
function relojFalso() {
  let ahora = 0, sig = 1
  const t = new Map<number, { en: number; fn: () => void }>()
  return {
    poner: (fn: () => void, ms: number) => { const id = sig++; t.set(id, { en: ahora + ms, fn }); return id },
    quitar: (id: unknown) => { t.delete(id as number) },
    avanzar(ms: number) { ahora += ms; for (const [id, x] of [...t].sort((a, b) => a[1].en - b[1].en)) if (x.en <= ahora) { t.delete(id); x.fn() } },
  }
}

test('el rebote guarda una sola vez, 800 ms después de la última tecla', () => {
  assert.equal(ESPERA_AUTOGUARDADO_MS, 800)
  const r = relojFalso(); let veces = 0
  const reb = crearRebote(() => { veces++ }, ESPERA_AUTOGUARDADO_MS, r)
  reb.programar(); r.avanzar(500); reb.programar(); r.avanzar(500); reb.programar()
  assert.equal(veces, 0); assert.equal(reb.pendiente, true)
  r.avanzar(799); assert.equal(veces, 0)
  r.avanzar(1); assert.equal(veces, 1); assert.equal(reb.pendiente, false)
  r.avanzar(5000); assert.equal(veces, 1)
})

test('«ahora» guarda lo pendiente sin esperar (salir de Markdown, ⌘S); sin pendiente no hace nada', () => {
  const r = relojFalso(); let veces = 0
  const reb = crearRebote(() => { veces++ }, 800, r)
  assert.equal(reb.ahora(), false); assert.equal(veces, 0)
  reb.programar(); assert.equal(reb.ahora(), true); assert.equal(veces, 1)
  r.avanzar(2000); assert.equal(veces, 1, 'no vuelve a salir al vencer')
  reb.programar(); reb.cancelar(); r.avanzar(2000); assert.equal(veces, 1)
})

test('la relectura de cada 3 s nunca pisa lo que escribes', () => {
  const propios = new Set(['v1', 'v2'])
  // la versión sobre la que escribes, o una que guardaste tú (la relectura llegó antes que la respuesta del PUT)
  assert.equal(anteDisco({ enDisco: 'v2', base: 'v2', propios, pendiente: true, enVuelo: false }), 'igual')
  assert.equal(anteDisco({ enDisco: 'v1', base: 'v2', propios, pendiente: true, enVuelo: false }), 'igual')
  // con un guardado en vuelo se espera su respuesta: el hash nuevo puede ser el propio
  assert.equal(anteDisco({ enDisco: 'v3', base: 'v2', propios, pendiente: true, enVuelo: true }), 'igual')
  // cambió fuera (Levy, otra ventana) y tienes texto sin guardar: no se pisa nada, se avisa
  assert.equal(anteDisco({ enDisco: 'v3', base: 'v2', propios, pendiente: true, enVuelo: false }), 'conflicto')
  // cambió fuera y no tienes nada pendiente: se toma lo del disco
  assert.equal(anteDisco({ enDisco: 'v3', base: 'v2', propios, pendiente: false, enVuelo: false }), 'adoptar')
})

test('el indicador: Guardando… en cuanto escribes, Guardado al volver, y el conflicto manda', () => {
  const e = (x: Partial<Parameters<typeof estadoGuardado>[0]>) => estadoGuardado({ pendiente: false, enVuelo: false, conflicto: false, error: false, ...x })
  assert.equal(e({}), 'guardado')
  assert.equal(e({ pendiente: true }), 'guardando')
  assert.equal(e({ enVuelo: true }), 'guardando')
  assert.equal(e({ error: true }), 'error')
  assert.equal(e({ error: true, pendiente: true }), 'guardando', 'la siguiente tecla reintenta')
  assert.equal(e({ conflicto: true, pendiente: true, enVuelo: true }), 'conflicto')
})

test('la vista: un conmutador Vista / Markdown, sin botón Editar ni Guardar, con Comentar y Descargar', () => {
  const doc = readFileSync(new URL('../../src/features/cabina/vistas/Documento.tsx', import.meta.url), 'utf8')
  assert.match(doc, /nombre: tr\('Vista'\)/)
  assert.match(doc, /'Markdown'/)
  assert.doesNotMatch(doc, /tr\('Editar'\)|tr\('Guardar'\)/)
  assert.match(doc, /tr\('Comentar'\)/)
  assert.match(doc, /<BotonDescargar url=\{data\.descarga\}/)
  // la guarda de concurrencia del servidor sigue: el PUT lleva la versión sobre la que se escribe
  assert.match(doc, /body: JSON\.stringify\(\{ ruta, texto: enviado, base: base\.current \}\)/)
  assert.match(doc, /r\.status === 409/)
})
