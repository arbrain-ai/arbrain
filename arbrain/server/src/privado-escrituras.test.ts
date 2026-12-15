// Lo que el daemon guarda de la persona queda privado también en Windows (ACL del usuario y SYSTEM),
// no solo con el modo 0600/0700 de Unix. Cada sitio escribe a su ruta de verdad dentro de una carpeta temporal.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { esPrivado } from './privado.js'
import { crearProcedencia } from './cliente/procedencia.js'
import { agregarReglaDe } from './cliente/reglas-siempre.js'
import { pausar, reanudar, _pausaParaPruebas } from './cliente/pausa.js'
import { aceptarHuella } from './cliente/hooks-proyecto.js'
import { marcarContaminada } from './guardia-agentes.js'
import { asegurarSecretoDecidir } from './autonomia/bandeja.js'
import { anotarHechoSolo, fijarPolitica } from './autonomia/politica.js'
import { acquireCompileLock } from './compile-runtime.js'
import { prepararHome, homeDeRuta } from './modelos/codex-proveedor.js'
import { rutaDeCuenta } from './modelos/registro.js'
import { capturarWeb } from './manos/cerebro.js'
import { publicarTokenExtension, token } from './manos/web/puente.js'

let base = ''
const guardadas = { ...process.env }
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'privado-escrituras-'))
  process.env.ARBRAIN_CONFIG_DIR = join(base, 'datos', 'config')
  process.env.ARBRAIN_DATA_DIR = join(base, 'datos')
})
afterEach(() => {
  for (const k of Object.keys(process.env)) if (!(k in guardadas)) delete process.env[k]
  Object.assign(process.env, guardadas)
  _pausaParaPruebas(null)
  rmSync(base, { recursive: true, force: true })
})

const privado = (ruta: string) => expect(esPrivado(ruta, 0o600), ruta).toBe(true)
const privada = (ruta: string) => expect(esPrivado(ruta, 0o700), ruta).toBe(true)

describe('escrituras de estado privadas', () => {
  it('procedencia de lo externo', () => {
    const archivo = join(base, 'datos', 'procedencia-externa.json')
    crearProcedencia(archivo).marcar('/nota.md', 'https://ejemplo.test')
    privado(archivo)
    privada(join(base, 'datos'))
  })

  it('reglas de siempre', () => {
    agregarReglaDe('Bash', 'git status', 'git status')
    privado(join(process.env.ARBRAIN_CONFIG_DIR!, 'reglas-siempre.json'))
  })

  it('pausa', () => {
    pausar(1_000)
    privado(join(process.env.ARBRAIN_CONFIG_DIR!, 'pausa.json'))
    reanudar()
  })

  it('huella de ganchos aceptada', () => {
    aceptarHuella('a'.repeat(64))
    privado(join(process.env.ARBRAIN_CONFIG_DIR!, 'hooks-aceptados.json'))
  })

  it('sesiones contaminadas', () => {
    marcarContaminada(`sesion-${Date.now()}`, 'https://ejemplo.test')
    privado(join(process.env.ARBRAIN_DATA_DIR!, 'sesiones-contaminadas.json'))
  })

  it('secreto de decidir de la bandeja', () => {
    const ruta = join(base, 'autonomia', 'secreto-decidir')
    process.env.ARBRAIN_SECRETO_DECIDIR_ARCHIVO = ruta
    expect(asegurarSecretoDecidir()).toMatch(/^[0-9a-f]{64}$/)
    privado(ruta)
    privada(join(base, 'autonomia'))
  })

  it('política de autonomía y bitácora de lo que hizo solo', () => {
    const politica = join(base, 'autonomia', 'politica.json')
    const hechoSolo = join(base, 'hecho-solo')
    process.env.ARBRAIN_POLITICA_AUTONOMIA = politica
    process.env.ARBRAIN_HECHO_SOLO_DIR = hechoSolo
    process.env.ARBRAIN_EDICION = 'original'
    fijarPolitica('equilibrado')
    privado(politica)
    anotarHechoSolo({ clase: 'agenda', que: 'moví una cita' })
    privada(hechoSolo)
    const [dia] = readdirSync(hechoSolo)
    privado(join(hechoSolo, dia))
  })

  it('candado de compilación', () => {
    const lock = join(base, 'compilando.lock')
    const soltar = acquireCompileLock(lock)
    expect(soltar).not.toBeNull()
    privado(lock)
    soltar!()
  })

  it('CODEX_HOME de una ruta por API', () => {
    const ruta = rutaDeCuenta('deepseek')!
    const usuario = join(base, 'usuario')
    vi.stubEnv('HOME', usuario)
    vi.stubEnv('USERPROFILE', usuario)
    const home = prepararHome(ruta)
    expect(home).toBe(homeDeRuta(ruta))
    expect(home.startsWith(usuario)).toBe(true)
    privada(home)
    privado(join(home, 'config.toml'))
    privado(join(home, 'models.json'))
    vi.unstubAllEnvs()
  })

  it('capturas de la web', async () => {
    process.env.MANOS_WEB_DIR = join(base, 'web')
    const web = { canal: { llamar: async () => ({ png: Buffer.from('png').toString('base64') }) } } as unknown as Parameters<typeof capturarWeb>[0]
    const ruta = await capturarWeb(web, 7)
    privado(ruta!)
    privada(join(base, 'web', 'capturas'))
  })

  it('token del puente web y token.json de la extensión', () => {
    const dir = join(base, 'web')
    const t = token(dir)
    privado(join(dir, 'token'))
    privada(dir)
    const ext = join(base, 'extension')
    mkdirSync(ext)
    writeFileSync(join(ext, 'manifest.json'), '{}')
    const ruta = publicarTokenExtension(t, 47917, ext)
    expect(JSON.parse(readFileSync(ruta!, 'utf8'))).toEqual({ token: t, puerto: 47917 })
    privado(ruta!)
    expect(readdirSync(ext).filter(n => n.endsWith('.tmp'))).toEqual([])
  })

  it('base de datos del daemon (edición cliente)', async () => {
    const store = join(base, 'datos', 'store')
    process.env.CLAUDECLAW_STORE_DIR = store
    process.env.ARBRAIN_UPLOADS_DIR = join(base, 'datos', 'uploads')
    process.env.ARBRAIN_EDICION = 'cliente'
    vi.resetModules()
    const { initDatabase, getDb } = await import('./db.js')
    initDatabase()
    privada(store)
    privado(join(store, 'claudeclaw.db'))
    getDb().close()
  })
})
