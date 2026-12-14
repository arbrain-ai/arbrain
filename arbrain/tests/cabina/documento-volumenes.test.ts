// Discos externos del dueño (3 dic 2026, Daniel: «resuelve esto no debio pasar»). La videoteca de ~/Developer quedó con
// enlaces hacia /Volumes/KINGSTON tras el mover del 13 nov y la vista documento los rechazaba: Levy tuvo que copiar los
// videos a local. Ahora un enlace cuyo DESTINO real está en un disco externo montado se lee, solo lectura; los volúmenes
// del sistema, Time Machine, copias de seguridad y credenciales siguen fuera; la edición cliente no sale de su cerebro.
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { destinoPermitido, resolverRuta, rutaPermitida, soloLectura, volumenExterno } from '../../src/features/cabina/documento/ruta'
import { resolverEnDisco } from '../../src/lib/cabina/documento-disco'

const r = { repo: '/Users/x/Developer/artificial-brain', home: '/Users/x' }
const dueno = { ...r, volumenes: true }

test('volumenExterno: discos del dueño sí; sistema, Time Machine y ocultos no', () => {
  assert.equal(volumenExterno('/Volumes/KINGSTON/09-MAQUINAS/a.mp4'), '/Volumes/KINGSTON')
  assert.equal(volumenExterno('/Volumes/Disco Daniel'), '/Volumes/Disco Daniel')
  for (const p of ['/Volumes/Recovery/x', '/Volumes/Preboot/x', '/Volumes/VM/x', '/Volumes/Data/x', '/Volumes/Update/x', '/Volumes/Macintosh HD/Users/x',
    '/Volumes/Time Machine/x', '/Volumes/TimeMachine Backups/x', '/Volumes/.timemachine/x', '/Volumes/com.apple.TimeMachine.localsnapshots/x',
    '/Users/x/Developer/a.mp4', '/VolumesFalso/KINGSTON/a.mp4', 'C:/Volumes/KINGSTON/a.mp4'])
    assert.equal(volumenExterno(p), null, p)
})

test('destinoPermitido: un enlace hacia el KINGSTON se lee; sin la bandera (edición cliente) no', () => {
  const real = '/Volumes/KINGSTON/09-MAQUINAS/descarga/practicas/final/por-que-cinco-v2.mp4'
  assert.ok(rutaPermitida(real, r), 'rutaPermitida sola sigue sin conocer los discos')
  assert.equal(destinoPermitido(real, dueno), null)
  assert.ok(destinoPermitido(real, r), 'sin volumenes (edición cliente) sigue fuera')
  // Lo de siempre no cambia.
  assert.equal(destinoPermitido('/Users/x/Developer/videoteca/a.mp4', dueno), null)
  assert.ok(destinoPermitido('/etc/hosts', dueno))
  assert.ok(destinoPermitido('/Volumes/Recovery/a.mp4', dueno))
})

test('destinoPermitido: en el disco tampoco pasan credenciales ni copias de seguridad', () => {
  for (const p of ['/Volumes/KINGSTON/home/.ssh/notas.md', '/Volumes/KINGSTON/x/.gnupg/a.txt', '/Volumes/KINGSTON/x/.aws/c.txt', '/Volumes/KINGSTON/x/.kube/config.md',
    '/Volumes/KINGSTON/x/.docker/config.md', '/Volumes/KINGSTON/x/.env.local', '/Volumes/KINGSTON/x/id_ed25519', '/Volumes/KINGSTON/x/clave.pem',
    '/Volumes/KINGSTON/credenciales-operativas.md', '/Volumes/KINGSTON/Backups.backupdb/Mac/Users/x/a.md', '/Volumes/KINGSTON/Mac.sparsebundle/a.md'])
    assert.ok(destinoPermitido(p, dueno), p)
})

test('la ruta PEDIDA sigue en las raíces de siempre: el disco solo se alcanza por un enlace', () => {
  assert.ok('error' in resolverRuta('/Volumes/KINGSTON/a.mp4', dueno))
})

test('solo lectura: lo que vive en un disco externo no se edita desde el panel', () => {
  assert.equal(soloLectura('/Volumes/KINGSTON/notas.md'), true)
  assert.equal(soloLectura('/Users/x/Developer/notas.md'), false)
})

test('resolverEnDisco: un enlace hacia un disco que NO está montado no pasa', async () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'doc-volumen-')))
  try {
    const repo = join(base, 'repo'); mkdirSync(repo)
    symlinkSync('/Volumes/NO-EXISTE-3dic/a.mp4', join(repo, 'roto.mp4'))
    await assert.rejects(resolverEnDisco('roto.mp4', { repo, home: join(base, 'home'), volumenes: true }), (e: Error & { status?: number }) => e.status === 404)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

/** Un archivo real en un disco externo montado (el KINGSTON del Studio), si lo hay: la prueba de punta a punta. */
function archivoEnDisco(): string | null {
  if (!existsSync('/Volumes')) return null
  for (const v of readdirSync('/Volumes')) {
    const raiz = `/Volumes/${v}`
    if (!volumenExterno(raiz)) continue
    try { if (statSync(raiz).dev === statSync('/Volumes').dev) continue } catch { continue }
    try { const f = readdirSync(raiz).find(n => !n.startsWith('.') && statSync(join(raiz, n)).isFile() && /\.(md|txt|mp4|png|jpg|pdf)$/i.test(n)); if (f) return join(raiz, f) } catch { /* sin permiso */ }
    try {
      for (const d of readdirSync(raiz).filter(n => !n.startsWith('.')).slice(0, 20)) {
        const sub = join(raiz, d)
        if (!statSync(sub).isDirectory()) continue
        const f = readdirSync(sub).find(n => !n.startsWith('.') && /\.(md|txt|mp4|png|jpg|pdf)$/i.test(n) && statSync(join(sub, n)).isFile())
        if (f) return join(sub, f)
      }
    } catch { /* sin permiso */ }
  }
  return null
}

test('resolverEnDisco: enlace en el repo hacia un disco externo montado → se lee (si el equipo tiene uno)', async t => {
  const destino = archivoEnDisco()
  if (!destino) { t.skip('no hay disco externo montado en este equipo'); return }
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'doc-volumen-')))
  try {
    const repo = join(base, 'repo'); mkdirSync(repo); writeFileSync(join(repo, 'a.md'), '#')
    const nombre = 'enlace' + destino.slice(destino.lastIndexOf('.'))
    symlinkSync(destino, join(repo, nombre))
    const doc = await resolverEnDisco(nombre, { repo, home: join(base, 'home'), volumenes: true })
    assert.equal(doc.real, realpathSync(destino))
    // Sin la bandera (edición cliente) el mismo enlace se niega.
    await assert.rejects(resolverEnDisco(nombre, { repo, home: join(base, 'home') }), (e: Error & { status?: number }) => e.status === 403)
  } finally { rmSync(base, { recursive: true, force: true }) }
})
