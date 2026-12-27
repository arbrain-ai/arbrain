import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:net'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClienteCasa, revisarPermisosCasa, rutaTokenCasa } from './casa.js'

/**
 * Computer use del alumno en macOS tras actualizar (14 dic 2026, docs/builds/computer-use-alumno-2026-12-14).
 *
 * ArbrainManos va firmada ad-hoc y macOS ata su permiso de Accesibilidad a la huella del binario: cada versión nueva lo
 * pierde mientras Ajustes del Sistema lo sigue mostrando encendido. Nada en la edición cliente llamaba `pedir_permisos`,
 * así que macOS nunca volvía a preguntar y computer use encendido no servía. Estas pruebas fijan que el cliente de las
 * manos revisa la salud de la app que sirve y, si le falta Accesibilidad, le pide los permisos (una vez por proceso).
 */
const previo = { ed: process.env.ARBRAIN_EDICION, cfg: process.env.ARBRAIN_CONFIG_DIR }
const config = mkdtempSync(join(tmpdir(), 'manos-permisos-mac-'))
const ruta = join(config, 'manos.sock')
const app = join(config, 'ArbrainManos.app')
mkdirSync(app)
let accesibilidad = false
let ops: string[] = []
let servidor: Server

const win = process.platform === 'win32'

beforeAll(async () => {
  if (win) return
  process.env.ARBRAIN_EDICION = 'cliente'
  process.env.ARBRAIN_CONFIG_DIR = config
  // ArbrainManos falsa: saludo con token (Edicion.swift), `salud` con el permiso que diga la prueba, `pedir_permisos`.
  servidor = createServer(s => {
    let bufer = '', autenticada = false
    s.setEncoding('utf8')
    s.on('data', (d: string) => {
      bufer += d
      let i: number
      while ((i = bufer.indexOf('\n')) >= 0) {
        const p = JSON.parse(bufer.slice(0, i)); bufer = bufer.slice(i + 1)
        if (!autenticada) {
          if (p.token !== readFileSync(rutaTokenCasa(), 'utf8').trim()) { s.end(JSON.stringify({ id: p.id, ok: false, error: 'no autorizado' }) + '\n'); return }
          autenticada = true
          s.write(JSON.stringify({ id: p.id, ok: true, r: { hola: true } }) + '\n')
          continue
        }
        ops.push(p.op)
        const r = p.op === 'salud' ? { accesibilidad, grabacion_pantalla: accesibilidad, ok: accesibilidad, version: '0.2.2' }
          : p.op === 'pedir_permisos' ? { paneles_abiertos: ['Accesibilidad'], caducados_limpiados: ['Accesibilidad'] }
          : { pong: true }
        s.write(JSON.stringify({ id: p.id, ok: true, r }) + '\n')
      }
    })
  })
  await new Promise<void>(ok => servidor.listen(ruta, ok))
})
afterAll(() => {
  servidor?.close()
  if (previo.ed === undefined) delete process.env.ARBRAIN_EDICION; else process.env.ARBRAIN_EDICION = previo.ed
  if (previo.cfg === undefined) delete process.env.ARBRAIN_CONFIG_DIR; else process.env.ARBRAIN_CONFIG_DIR = previo.cfg
})
beforeEach(() => { ops = []; ClienteCasa.permisosRevisados = false })

const esperar = async (cond: () => boolean, ms = 2000) => { const t = Date.now(); while (!cond() && Date.now() - t < ms) await new Promise(r => setTimeout(r, 20)) }

describe('revisarPermisosCasa', () => {
  it('con Accesibilidad vigente no pide nada (un permiso que vale nunca se toca)', async () => {
    const pedidos: string[] = []
    expect(await revisarPermisosCasa(async op => { pedidos.push(op); return { accesibilidad: true } })).toBe('ok')
    expect(pedidos).toEqual(['salud'])
  })
  it('sin Accesibilidad (permiso de una versión anterior) le pide los permisos a ArbrainManos', async () => {
    const pedidos: string[] = []
    expect(await revisarPermisosCasa(async op => { pedidos.push(op); return op === 'salud' ? { accesibilidad: false } : {} })).toBe('pedidos')
    expect(pedidos).toEqual(['salud', 'pedir_permisos'])
  })
  it('si la app no responde, no lanza (la herramienta dará su propio error)', async () => {
    expect(await revisarPermisosCasa(async () => { throw new Error('sin socket') })).toBe('sin_respuesta')
  })
})

describe.skipIf(win)('cliente de las manos · edición cliente en macOS', () => {
  it('al conectar con una ArbrainManos sin Accesibilidad, le pide los permisos una vez', async () => {
    accesibilidad = false
    const c = new ClienteCasa(ruta, app, 's-permisos', 'prueba')
    expect(await c.llamar('ping')).toEqual({ pong: true })
    await esperar(() => ops.includes('pedir_permisos'))
    expect(ops).toContain('salud')
    expect(ops).toContain('pedir_permisos')
    // Una segunda conexión del mismo proceso no vuelve a abrir el aviso de macOS.
    c.cerrar()
    const d = new ClienteCasa(ruta, app, 's-permisos-2', 'prueba')
    ops = []
    await d.llamar('ping')
    await new Promise(r => setTimeout(r, 150))
    expect(ops).toEqual(['ping'])
    d.cerrar()
  })

  it('con Accesibilidad vigente solo revisa la salud', async () => {
    accesibilidad = true
    const c = new ClienteCasa(ruta, app, 's-permisos-3', 'prueba')
    await c.llamar('ping')
    await esperar(() => ops.includes('salud'))
    await new Promise(r => setTimeout(r, 100))
    expect(ops).toContain('salud')
    expect(ops).not.toContain('pedir_permisos')
    c.cerrar()
  })
})
