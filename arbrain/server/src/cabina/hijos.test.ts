/**
 * Hijos de un subagente (2 dic 2026) sobre líneas REALES de bitácoras, anonimizadas con
 * docs/builds/2026-12-02-taller-subagentes-anidados/anonimizar.py:
 *  - claude-hijos-primer-plano: un orquestador con tres hijos de primer plano abiertos (nada cerró aún).
 *  - claude-hijos-fondo: dos hijos en segundo plano; su tool_result dice «async_launched» y cierran por notificación.
 *  - claude-hijos-cierre: dos hijos de primer plano que cierran con notificación y luego su tool_result.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { adaptador, aplicarLinea, bitacoraVacia, leerBitacora, type Bitacora } from './harness/index.js'
import { resumenHijos } from './hijos.js'

const lineas = (n: string) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'harness', 'muestras', `${n}.jsonl`), 'utf8').split('\n').filter(l => l.trim())
const AHORA = 1_800_000_000_000
const claude = adaptador('claude')!
/** Las primeras `hasta` líneas (todas si se omite), como las leería el servidor en vivo, con un reloj fijo. */
function leer(ls: string[], hasta = ls.length, ahora = AHORA): Bitacora {
  const b = bitacoraVacia(), estado = {}
  for (const l of ls.slice(0, hasta)) aplicarLinea(b, l, claude, estado, ahora)
  return b
}

describe('hijos de primer plano abiertos (orquestador real con tres nodos)', () => {
  const ls = lineas('claude-hijos-primer-plano')

  it('cuenta los tres trabajando, en el orden en que nacieron, sin terminados', () => {
    const r = resumenHijos(leer(ls).hijos, true)!
    expect(r.trabajando).toBe(3)
    expect(r.terminados).toBe(0)
    expect(r.fallaron).toBe(0)
    expect(r.lista.map(h => h.descripcion)).toEqual(['Nodo DATOS del planeta', 'Nodo GLOBO 3D/2D', 'Nodo JUGADORES y arnés'])
    expect(r.lista.every(h => !h.fondo && h.tipo === 'general-purpose' && h.propios === 0)).toBe(true)
  })

  it('la actividad de cada hijo sale de sus eventos con parent_tool_use_id', () => {
    const r = resumenHijos(leer(ls).hijos, true)!
    expect(r.lista.map(h => h.actividad)).toEqual(['Corriendo un comando', 'Corriendo un comando', 'Corriendo un comando'])
  })

  it('el arranque se estima con lo que el CLI dice que lleva (latido de 30 s y duración del progreso)', () => {
    const r = resumenHijos(leer(ls).hijos, true)!
    // el último latido de DATOS dice 510 s: arrancó a lo más 510 s antes de la lectura
    const datos = r.lista[0]
    expect(datos.desde).toBeLessThanOrEqual(AHORA - 510_000)
    expect(datos.desde).toBeGreaterThan(AHORA - 3_600_000)
    // leído en vivo, línea por línea con el reloj avanzando, el primero que se vio no se corre hacia adelante
    const b = bitacoraVacia(), estado = {}
    ls.forEach((l, i) => aplicarLinea(b, l, claude, estado, AHORA + i * 1000))
    expect(b.hijos!['toolu_01PXSDkHs8G7nnSaGYNiAEAz'].desde).toBeLessThanOrEqual(AHORA + 48_000)
  })

  it('antes del tercer lanzamiento hay dos', () => {
    expect(resumenHijos(leer(ls, 59).hijos, true)!.trabajando).toBe(2)
  })

  it('el paso del orquestador es el suyo (pidió ayuda), no el de un hijo', () => {
    expect(leer(ls).turnos.at(-1)!.paso?.herramienta).toBe('Agent')
  })

  it('sin proceso vivo no hay píldora', () => {
    expect(resumenHijos(leer(ls).hijos, false)).toBeUndefined()
  })

  it('si el proceso sale con hijos abiertos, se fueron con él', () => {
    const b = leer([...ls, JSON.stringify({ arbrain: 'salida', codigo: 1, en: AHORA })])
    expect(Object.values(b.hijos!).map(h => h.estado)).toEqual(['detenido', 'detenido', 'detenido'])
    expect(resumenHijos(b.hijos, true)).toBeUndefined()
  })

  it('un turno nuevo empieza sin hijos', () => {
    const b = leer([...ls, JSON.stringify({ arbrain: 'salida', codigo: 0, en: AHORA }), JSON.stringify({ arbrain: 'inicio', texto: 'sigue', en: AHORA })])
    expect(b.hijos).toBeUndefined()
  })

  it('un hijo que lanza a otro cuenta como «propio» de ese hijo, no del orquestador', () => {
    const nieto = JSON.stringify({ type: 'assistant', parent_tool_use_id: 'toolu_01WfYvQZqJu8yXJjwWKvA42w', message: { content: [{ type: 'tool_use', id: 'toolu_nieto', name: 'Agent', input: { description: 'Revisar el globo', prompt: 'x' } }] } })
    const r = resumenHijos(leer([...ls, nieto]).hijos, true)!
    expect(r.trabajando).toBe(3)
    expect(r.lista.find(h => h.descripcion === 'Nodo GLOBO 3D/2D')!.propios).toBe(1)
    expect(r.lista.find(h => h.descripcion === 'Nodo GLOBO 3D/2D')!.actividad).toBe('Pidiendo ayuda a otro agente')
  })

  it('un tool_result con error cierra al hijo como fallido', () => {
    const error = JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_012Ez4AjTUja2dnW3w9bRgJ6', is_error: true, content: 'x' }] } })
    const r = resumenHijos(leer([...ls, error]).hijos, true)!
    expect(r.trabajando).toBe(2)
    expect(r.fallaron).toBe(1)
  })
})

describe('hijos en segundo plano (cierran por notificación)', () => {
  const ls = lineas('claude-hijos-fondo')

  it('«async_launched» no lo cierra: sigue trabajando y se marca de fondo', () => {
    const r = resumenHijos(leer(ls, 27).hijos, true)!
    expect(r.trabajando).toBe(1)
    expect(r.lista[0]).toMatchObject({ descripcion: 'Verify physics history quotes', fondo: true })
  })

  it('la notificación «completed» lo cierra y queda en terminados', () => {
    expect(resumenHijos(leer(ls, 52).hijos, true)).toBeUndefined()
    const r = resumenHijos(leer(ls, 73).hijos, true)!
    expect(r.trabajando).toBe(1)
    expect(r.terminados).toBe(1)
    expect(r.lista[0].descripcion).toBe('Fresh critic of script v1')
  })

  it('al final del turno todos terminaron y duran lo que dijo el CLI', () => {
    const b = leer(ls)
    expect(Object.values(b.hijos!).map(h => [h.estado, Math.round(h.seg)])).toEqual([['terminado', 86], ['terminado', 238]])
    expect(resumenHijos(b.hijos, true)).toBeUndefined()
  })
})

describe('hijos de primer plano que terminan', () => {
  const ls = lineas('claude-hijos-cierre')

  it('mientras corre cuenta uno; al cerrar, ninguno', () => {
    expect(resumenHijos(leer(ls, 90).hijos, true)!.trabajando).toBe(1)
    const b = leer(ls)
    expect(Object.values(b.hijos!).map(h => h.estado)).toEqual(['terminado', 'terminado'])
    expect(Object.values(b.hijos!).map(h => Math.round(h.seg))).toEqual([54, 65])
  })
})

describe('otros arneses sin el dato', () => {
  it.each([['codex', 'codex-reanudar'], ['opencode', 'opencode-herramienta'], ['qwen', 'qwen-herramienta'], ['gemini', 'gemini-lanzar']])('%s: sin hijos y sin fallar', (h, m) => {
    const b = leerBitacora(lineas(m).join('\n'), adaptador(h)!)
    expect(b.turnos.length).toBeGreaterThan(0)
    expect(b.hijos).toBeUndefined()
    expect(resumenHijos(b.hijos, true)).toBeUndefined()
  })
})

it('atribuye a cada hijo su modelo efectivo sin heredar el pedido ni el del padre', () => {
  const lanzamiento = JSON.stringify({ type: 'assistant', message: { model: 'claude-opus-5-6',
    content: ['uno', 'dos'].map(id => ({ type: 'tool_use', id, name: 'Agent', input: { description: id, model: 'opus' } })) } })
  const respuesta = (id: string, model: string) => JSON.stringify({ type: 'assistant', parent_tool_use_id: id,
    message: { model, content: [{ type: 'text', text: 'ok' }] } })
  const modelos = (...ls: string[]) => resumenHijos(leer([lanzamiento, ...ls]).hijos, true)!.lista.map(h => h.modelo)
  expect(modelos()).toEqual([undefined, undefined])
  expect(modelos(respuesta('dos', 'claude-haiku-5-5'), respuesta('dos', '<synthetic>'), respuesta('uno', 'claude-opus-5-6')))
    .toEqual(['claude-opus-5-6', 'claude-haiku-5-5'])
})
