import { existsSync, mkdirSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { REPO, destinoPermitido, resolverRuta, tipoDocumento, validarDocumento, volumenExterno } from './documento.js'
import { callCabina, parseMostrar } from './tools.js'

const raices = { repo: resolve('/Users/x/Developer/artificial-brain'), home: resolve('/Users/x') }
const TMP = process.platform === 'win32' ? tmpdir() : '/tmp'

describe('vista documento', () => {
  it('resuelve relativa al repo, ~ y absoluta dentro de las raíces', () => {
    expect(resolverRuta('docs/a.md', raices)).toEqual({ abs: join(raices.repo, 'docs', 'a.md') })
    expect(resolverRuta('~/Developer/otro/b.txt', raices)).toEqual({ abs: join(raices.home, 'Developer', 'otro', 'b.txt') })
    expect(resolverRuta(join(TMP, 'c.html'), raices)).toEqual({ abs: join(TMP, 'c.html') })
  })
  it('rechaza subir, salir de las raíces y credenciales', () => {
    expect(resolverRuta('docs/../../x.md', raices)).toMatchObject({ error: expect.stringMatching(/\.\./) })
    expect(resolverRuta('/etc/hosts', raices)).toMatchObject({ error: expect.stringMatching(/repo/) })
    expect(resolverRuta('~/Library/a.md', raices)).toMatchObject({ error: expect.any(String) })
    expect(resolverRuta('~/Developer/p/.ssh/notas.md', raices)).toMatchObject({ error: expect.stringMatching(/credenciales/) })
    expect(resolverRuta('~/Developer/p/.docker/a.txt', raices)).toMatchObject({ error: expect.any(String) })
    for (const n of ['.env', '.env.local', 'id_rsa', 'cert.pem', 'clave.key', 'credenciales-operativas.md'])
      expect(resolverRuta(`~/Developer/p/${n}`, raices)).toMatchObject({ error: expect.stringMatching(/llave|credencial/) })
  })
  it('clasifica por extensión y nunca enseña código', () => {
    expect(['a.md', 'a.txt', 'a.html', 'a.mmd', 'a.png', 'a.mov', 'a.ts', 'a.json', 'a.zip'].map(tipoDocumento))
      .toEqual(['md', 'txt', 'html', 'mermaid', 'imagen', 'video', 'codigo', 'codigo', 'otro'])
    expect(validarDocumento('arbrain/server/src/cabina/tools.ts')).toMatchObject({ error: expect.stringMatching(/código/) })
  })
  it('exige que exista y que un enlace no salga de lo permitido', () => {
    const dir = join(TMP, `cabina-doc-test-${process.pid}`)
    mkdirSync(dir, { recursive: true })
    writeFileSync(`${dir}/ok.md`, '# hola')
    try { symlinkSync(process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'win.ini') : '/etc/hosts', `${dir}/fuera.md`) } catch { /* ya existe */ }
    expect(validarDocumento(`${dir}/ok.md`)).toMatchObject({ tipo: 'md' })
    expect(validarDocumento(`${dir}/no-existe.md`)).toMatchObject({ error: expect.stringMatching(/No existe/) })
    expect(validarDocumento(`${dir}/fuera.md`)).toMatchObject({ error: expect.stringMatching(/fuera/) })
    expect(validarDocumento(dir)).toMatchObject({ tipo: 'carpeta' })
  })
  it('mostrar documento: ruta, título de pestaña, compararCon y soltar', () => {
    // La raíz es la carpeta que contiene arbrain/server, se llame como se llame (checkout, worktree o copia del alumno).
    expect(existsSync(join(REPO, 'arbrain', 'server', 'package.json'))).toBe(true)
    const v = parseMostrar({ vista: 'documento', ruta: 'CLAUDE.md', titulo: 'Contrato', fijar: true, compararCon: 'HEAD' })
    expect(v).toMatchObject({ vista: 'documento', ruta: 'CLAUDE.md', titulo: 'Contrato', fijar: true, compararCon: 'HEAD' })
    expect(() => parseMostrar({ vista: 'documento' })).toThrow(/ruta/)
    expect(() => parseMostrar({ vista: 'calendario', ruta: 'CLAUDE.md' })).toThrow(/solo aplican/)
    expect(() => parseMostrar({ vista: 'documento', ruta: 'CLAUDE.md', fijar: true, soltar: true })).toThrow(/a la vez/)
    expect(callCabina('mostrar', { vista: 'documento', ruta: 'CLAUDE.md', titulo: 'Contrato', fijar: true }).text).toMatch(/«Contrato».*fijado como pestaña/)
    expect(callCabina('mostrar', { vista: 'documento', ruta: 'CLAUDE.md', soltar: true }).text).toMatch(/quitada/)
    expect(callCabina('mostrar', { vista: 'documento', ruta: 'arbrain/server/package.json' }).error).toBe(true)
  })
})

describe('visor único: pdf, audio, carpeta, versiones y tiempo', () => {
  it('clasifica pdf y audio y acepta tiempo, compararCon y versiones de video', () => {
    expect(['a.pdf', 'a.m4a', 'a.wav'].map(tipoDocumento)).toEqual(['pdf', 'audio', 'audio'])
    const dir = join(TMP, `cabina-visor-test-${process.pid}`)
    mkdirSync(dir, { recursive: true })
    for (const n of ['v1.mp4', 'v2.mp4', 'v3.mp4', 'a.m4a', 'x.pdf']) writeFileSync(`${dir}/${n}`, 'x')
    const ok = parseMostrar({ vista: 'documento', ruta: `${dir}/v1.mp4`, compararCon: `${dir}/v2.mp4`, versiones: [`${dir}/v3.mp4`], tiempo: 130.4 })
    expect(ok).toMatchObject({ compararCon: `${dir}/v2.mp4`, versiones: [`${dir}/v3.mp4`], tiempo: 130.4 })
    expect(() => parseMostrar({ vista: 'documento', ruta: `${dir}/x.pdf`, tiempo: 3 })).toThrow(/video y audio/)
    expect(() => parseMostrar({ vista: 'documento', ruta: `${dir}/v1.mp4`, compararCon: `${dir}/a.m4a` })).toThrow(/debe ser video/)
    expect(() => parseMostrar({ vista: 'documento', ruta: `${dir}/x.pdf`, versiones: [`${dir}/v1.mp4`] })).toThrow(/solo aplica a video e imagen/)
    expect(parseMostrar({ vista: 'documento', ruta: dir })).toMatchObject({ ruta: dir })
    expect(callCabina('mostrar', { vista: 'documento', ruta: `${dir}/v1.mp4`, tiempo: 12 }).text).toMatch(/abierto en 12 s/)
  })
})

describe('soltar por id de pestaña', () => {
  it('pestana solo con soltar:true y se entrega al comando', () => {
    expect(() => parseMostrar({ vista: 'calendario', pestana: 'levy-1' })).toThrow(/solo aplica con soltar/)
    expect(parseMostrar({ vista: 'calendario', soltar: true, pestana: 'levy-1' }).pestana).toBe('levy-1')
  })
})

// 3 dic 2026: la videoteca de ~/Developer quedó con enlaces hacia /Volumes/KINGSTON (mover del 13 nov) y mostrar los
// rechazaba con un aviso naranja. Un enlace cuyo destino real está en un disco externo montado del dueño se muestra.
describe('vista documento: enlaces hacia un disco externo del dueño', () => {
  const dueno = { ...raices, volumenes: true }
  it('discos del dueño sí; volúmenes del sistema, Time Machine y la edición cliente no', () => {
    expect(volumenExterno('/Volumes/KINGSTON/a.mp4')).toBe('/Volumes/KINGSTON')
    for (const p of ['/Volumes/Recovery/a', '/Volumes/Preboot/a', '/Volumes/Data/a', '/Volumes/Macintosh HD/a', '/Volumes/Time Machine/a', '/Volumes/.timemachine/a', '/Users/x/a'])
      expect(volumenExterno(p)).toBeNull()
    expect(destinoPermitido('/Volumes/KINGSTON/practicas/final/a.mp4', dueno)).toBeNull()
    expect(destinoPermitido('/Volumes/KINGSTON/practicas/final/a.mp4', raices)).toEqual(expect.any(String))
    expect(destinoPermitido('/Volumes/Recovery/a.mp4', dueno)).toEqual(expect.any(String))
    expect(resolverRuta('/Volumes/KINGSTON/a.mp4', raices)).toMatchObject({ error: expect.any(String) })
  })
  it('en el disco siguen fuera ~/.ssh, ~/.gnupg, ~/.aws, ~/.kube, ~/.docker, llaves y copias de seguridad', () => {
    for (const p of ['/Volumes/KINGSTON/u/.ssh/a.md', '/Volumes/KINGSTON/u/.gnupg/a.txt', '/Volumes/KINGSTON/u/.aws/a.txt', '/Volumes/KINGSTON/u/.kube/a.md',
      '/Volumes/KINGSTON/u/.docker/a.md', '/Volumes/KINGSTON/u/.env', '/Volumes/KINGSTON/u/id_rsa', '/Volumes/KINGSTON/Backups.backupdb/a.md'])
      expect(destinoPermitido(p, dueno)).toEqual(expect.any(String))
  })
  it.skipIf(process.platform === 'win32')('validarDocumento: un enlace en /tmp hacia un archivo del disco montado pasa; uno a un disco sin montar no', () => {
    const dir = `/tmp/cabina-doc-volumen-${process.pid}`
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true })
    try {
      symlinkSync('/Volumes/NO-EXISTE-3dic/a.mp4', `${dir}/desconectado.mp4`)
      expect(validarDocumento(`${dir}/desconectado.mp4`)).toMatchObject({ error: expect.stringMatching(/No existe/) })
      const destino = archivoEnDiscoMontado()
      if (!destino) return // este equipo no tiene disco externo: lo puro de arriba cubre la política
      const nombre = 'enlace' + destino.slice(destino.lastIndexOf('.'))
      symlinkSync(destino, `${dir}/${nombre}`)
      expect(validarDocumento(`${dir}/${nombre}`)).toMatchObject({ abs: `${dir}/${nombre}` })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

function archivoEnDiscoMontado(): string | null {
  if (!existsSync('/Volumes')) return null
  for (const v of readdirSync('/Volumes')) {
    const raiz = `/Volumes/${v}`
    if (!volumenExterno(raiz)) continue
    try { if (statSync(raiz).dev === statSync('/Volumes').dev) continue } catch { continue }
    try {
      for (const d of ['', ...readdirSync(raiz).filter(n => !n.startsWith('.')).slice(0, 20)]) {
        const sub = d ? join(raiz, d) : raiz
        if (!statSync(sub).isDirectory()) continue
        const f = readdirSync(sub).find(n => !n.startsWith('.') && /\.(md|txt|mp4|png|jpg|pdf)$/i.test(n) && statSync(join(sub, n)).isFile())
        if (f) return join(sub, f)
      }
    } catch { /* sin permiso */ }
  }
  return null
}
