import { afterAll, beforeAll, describe, it, expect } from 'vitest'
import { execSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { motivoFsRechazo, normalizarRutaWindows, resolverRutaFs, rutaSecreta } from './fs-acceso.js'

const home = '/Users/alumno'
const workspace = '/Users/alumno/Arbrain'

describe('/fs del daemon (AUDITORIA I6)', () => {
  it('instalación de Daniel: todo $HOME como siempre', () => {
    expect(motivoFsRechazo('/Users/alumno/.ssh/config', { home, cliente: false, workspace })).toBeNull()
    expect(motivoFsRechazo('/etc/passwd', { home, cliente: false, workspace })).toBe('fuera de $HOME')
  })
  it('edición cliente: solo el workspace y nunca secretos', () => {
    const op = { home, cliente: true, workspace }
    expect(motivoFsRechazo('/Users/alumno/.ssh/config', op)).toBe('fuera del workspace de Arbrain')
    expect(motivoFsRechazo('/Users/alumno/Arbrain/notas/plan.md', op)).toBeNull()
    expect(motivoFsRechazo('/Users/alumno/Arbrain/.env', op)).toBe('ruta con secretos')
    expect(motivoFsRechazo('/Users/alumno/Arbrain/arbrain/server/store/claudeclaw.db', op)).toBe('ruta con secretos')
    expect(motivoFsRechazo('/Users/alumno/ArbrainOtro/x.md', op)).toBe('fuera del workspace de Arbrain')
  })
  it('secretos por nombre y por carpeta; las plantillas .example no', () => {
    expect(rutaSecreta('/w/.env.local')).toBe(true)
    expect(rutaSecreta('/w/.env.local.example')).toBe(false)
    expect(rutaSecreta('/w/.mcp.json')).toBe(true)
    expect(rutaSecreta('/w/.aws/config')).toBe(true)
    expect(rutaSecreta('/w/docs/README.md')).toBe(false)
  })
  it('la carpeta secreta se reconoce sin importar mayúsculas (volúmenes que no las distinguen)', () => {
    expect(rutaSecreta('/w/.SSH/id_x', 'darwin')).toBe(true)
    expect(rutaSecreta('/w/Store/x.txt', 'darwin')).toBe(true)
  })
})

describe('/fs del daemon en Windows', () => {
  const w = { home: 'C:\\Users\\Ana', workspace: 'C:\\Users\\Ana\\Arbrain', plataforma: 'win32' as const }
  const cliente = { ...w, cliente: true }
  const AMBIGUA = 'nombre reservado o ambiguo de Windows'

  it('adentro del workspace se sirve sin importar mayúsculas, separadores mixtos ni el prefijo \\\\?\\', () => {
    for (const ok of [
      'C:\\Users\\Ana\\Arbrain\\notas\\plan.md', 'c:\\users\\ana\\arbrain\\NOTAS\\plan.md', 'C:/Users/Ana/Arbrain/notas/plan.md',
      '\\\\?\\C:\\Users\\Ana\\Arbrain\\notas\\plan.md', 'C:\\Users\\Ana\\Arbrain\\notas\\..\\notas\\plan.md', 'C:\\Users\\Ana\\Arbrain\\Resumen~1.docx',
    ]) expect(motivoFsRechazo(ok, cliente), ok).toBeNull()
  })
  it('afuera del workspace se rechaza: hermano con el mismo prefijo, otro disco, UNC y subida con ..', () => {
    for (const fuera of [
      'C:\\Users\\Ana\\ArbrainOtro\\x.md', 'D:\\Users\\Ana\\Arbrain\\x.md', '\\\\srv\\share\\Arbrain\\x.md',
      '\\\\?\\UNC\\srv\\share\\Arbrain\\x.md', 'C:\\Users\\Ana\\Arbrain\\..\\Documentos\\x.md', 'C:\\Users\\Ana\\.ssh\\config',
    ]) expect(motivoFsRechazo(fuera, cliente), fuera).toBe('fuera del workspace de Arbrain')
  })
  it('instalación original en Windows: todo $HOME, sin distinguir mayúsculas, nada fuera', () => {
    const original = { ...w, cliente: false }
    expect(motivoFsRechazo('c:\\USERS\\ana\\.ssh\\config', original)).toBeNull()
    expect(motivoFsRechazo('C:\\Windows\\win.ini', original)).toBe('fuera de $HOME')
    expect(motivoFsRechazo('C:\\Users\\Ana2\\x', original)).toBe('fuera de $HOME')
  })
  it('un secreto no se escapa con mayúsculas, puntos finales, flujo alterno ni separadores', () => {
    const base = 'C:\\Users\\Ana\\Arbrain\\'
    for (const secreto of [
      '.env', '.ENV', '.Env.local', '.env.', '.env ', '.env::$DATA', '.env:Zone.Identifier', 'servidor\\.mcp.json', '.SSH\\id_rsa',
      '.aws.\\config', 'datos\\base.DB', 'datos\\base.db:x', 'llaves\\clave.PEM', 'STORE\\claudeclaw.db',
    ]) expect(motivoFsRechazo(base + secreto, cliente), secreto).toBe('ruta con secretos')
    expect(motivoFsRechazo('\\\\?\\' + base + '.env', cliente)).toBe('ruta con secretos')
    expect(motivoFsRechazo('C:/Users/Ana/Arbrain/.env', cliente)).toBe('ruta con secretos')
    expect(motivoFsRechazo(base + '.env.example', cliente)).toBeNull()
    expect(motivoFsRechazo(base + 'docs\\README.md', cliente)).toBeNull()
  })
  it('nombres de dispositivo, nombres cortos 8.3 y el espacio \\\\.\\ se rechazan aunque estén dentro', () => {
    const base = 'C:\\Users\\Ana\\Arbrain\\'
    for (const r of [base + 'NUL', base + 'con.txt', base + 'notas\\COM1', base + 'lpt3.log', base + 'AUX:flujo', base + 'ENV~1', base + 'PROGRA~1\\x', '\\\\.\\C:\\Users\\Ana\\Arbrain\\x', '\\\\.\\NUL'])
      expect(motivoFsRechazo(r, cliente), r).toBe(AMBIGUA)
    expect(motivoFsRechazo('C:\\Users\\Ana\\Documentos\\NUL', { ...w, cliente: false })).toBe(AMBIGUA)
    expect(motivoFsRechazo(base + 'console.txt', cliente)).toBeNull()
    expect(motivoFsRechazo(base + 'comunicado.md', cliente)).toBeNull()
  })
  it('normalizarRutaWindows quita \\\\?\\ y deja UNC como \\\\srv\\share', () => {
    expect(normalizarRutaWindows('\\\\?\\C:\\a\\b')).toBe('C:\\a\\b')
    expect(normalizarRutaWindows('\\\\?\\UNC\\srv\\sh\\a')).toBe('\\\\srv\\sh\\a')
    expect(normalizarRutaWindows('C:/a//b/../c')).toBe('C:\\a\\c')
  })
})

describe('resolverRutaFs: la ruta real en disco que /fs sirve', () => {
  let raiz = ''
  let ws = ''
  beforeAll(() => {
    raiz = realpathSync.native(mkdtempSync(join(tmpdir(), 'fs-acceso-')))
    ws = join(raiz, 'espacio de trabajo largo')
    mkdirSync(join(ws, 'notas'), { recursive: true })
    writeFileSync(join(ws, 'notas', 'plan.md'), 'plan')
    writeFileSync(join(ws, '.env'), 'X=1')
    writeFileSync(join(raiz, 'fuera.md'), 'fuera')
  })
  afterAll(() => rmSync(raiz, { recursive: true, force: true }))

  const cliente = () => ({ home: raiz, cliente: true, workspace: ws })
  const corto = (p: string) => execSync(`for %I in ("${p}") do @echo %~sI`, { encoding: 'utf8', windowsHide: true }).trim()

  it('sirve lo que está dentro del workspace y niega secretos, lo de fuera y lo que no existe', () => {
    expect(resolverRutaFs(join(ws, 'notas', 'plan.md'), cliente())).toBe(join(ws, 'notas', 'plan.md'))
    expect(resolverRutaFs(join(ws, '.env'), cliente())).toBeNull()
    expect(resolverRutaFs(join(raiz, 'fuera.md'), cliente())).toBeNull()
    expect(resolverRutaFs(join(ws, 'no-existe.md'), cliente())).toBeNull()
    expect(resolverRutaFs(null, cliente())).toBeNull()
    expect(resolverRutaFs(join(raiz, 'fuera.md'), { home: raiz, cliente: false, workspace: ws })).toBe(join(raiz, 'fuera.md'))
  })
  it('~ y ~/ salen del $HOME recibido', () => {
    expect(resolverRutaFs('~', { home: ws, cliente: false, workspace: ws })).toBe(ws)
    expect(resolverRutaFs('~/notas', { home: ws, cliente: false, workspace: ws })).toBe(join(ws, 'notas'))
  })
  it.skipIf(process.platform !== 'win32')('Windows: el nombre corto 8.3 del workspace y de un archivo se resuelve a la ruta larga, y el secreto sigue negado', () => {
    const cortoWs = corto(ws)
    if (!cortoWs.includes('~')) return
    expect(resolverRutaFs(join(cortoWs, 'notas', 'plan.md'), cliente())).toBe(join(ws, 'notas', 'plan.md'))
    expect(resolverRutaFs(join(cortoWs, '.env'), cliente())).toBeNull()
    expect(resolverRutaFs(corto(join(ws, '.env')), cliente())).toBeNull()
    expect(resolverRutaFs(join(ws, 'notas', 'plan.md').toUpperCase(), cliente())).toBe(join(ws, 'notas', 'plan.md'))
  })
  it.skipIf(process.platform !== 'win32')('Windows: un workspace dado con su nombre corto sigue conteniendo sus archivos', () => {
    const cortoWs = corto(ws)
    if (!cortoWs.includes('~')) return
    expect(resolverRutaFs(join(ws, 'notas', 'plan.md'), { home: raiz, cliente: true, workspace: cortoWs })).toBe(join(ws, 'notas', 'plan.md'))
  })
})
