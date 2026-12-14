// El marcador queda registrado donde vive cada vista (etapa 2 del modelo del mundo, CONTRATO etapa 2 §1 y §4): vista
// `marcador` del panel y su ruta /mundo/marcador, opción del «+» en la app y en el servidor, solo para el dueño, fuera de la
// edición del alumno; y la rutina diaria que corre el script de resoluciones, con su mapa (solo en la instalación original).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { esVistaConocida, NOMBRE, resumen, rutaDe } from '../../src/features/cabina/model'
import { SECCIONES_MENU } from '../../src/features/cabina/panel/menu-orden'
import { canAccessRoute } from '../../src/lib/permissions'
import { APIS_CLIENTE, PAGINAS_CLIENTE, SECCIONES_PANEL_CLIENTE, VISTAS_CLIENTE, seccionPanelPermitida, vistaPermitidaEnCliente } from '../../src/lib/edicion'
import { DIR_MUNDO } from '../../src/lib/mundo/datos'
import { dirEstado } from '../../src/features/mundo/marcador/lab.mjs'

const leer = (r: string) => readFileSync(path.join(process.cwd(), r), 'utf8')

test('la vista marcador existe en el cliente: conocida, con nombre, resumen y su sección /mundo/marcador', () => {
  assert.equal(esVistaConocida('marcador'), true)
  assert.equal(rutaDe({ destino: 'marcador' }), '/mundo/marcador')
  assert.equal(NOMBRE.marcador, 'Marcador del mundo')
  assert.match(resumen({ vista: 'marcador' }), /^Marcador · /)
  assert.ok(existsSync(path.join(process.cwd(), 'src/app/(main)/mundo/marcador/page.tsx')))
  assert.ok(existsSync(path.join(process.cwd(), 'src/app/api/mundo-marcador/route.ts')))
  const cabina = leer('src/features/cabina/Cabina.tsx')
  assert.match(cabina, /case 'marcador': return <VistaMarcador/)
  assert.match(cabina, /marcador: Trophy/)
})

test('el «+» la ofrece en la app y en el servidor, en el mismo lugar (detrás de Mundo)', () => {
  assert.equal(SECCIONES_MENU.at(-1), 'marcador')
  assert.equal(SECCIONES_MENU.at(-2), 'mundo')
  assert.match(leer('src/features/cabina/panel/Secciones.tsx'), /\{ vista: 'marcador', nota: trMarca\(/)
  const servidor = leer('server/src/cabina/panel-ajustes.ts')
  assert.match(/export const SECCIONES = \[([^\]]*)\]/.exec(servidor)![1], /'mundo', 'marcador'\]?$/)
  assert.match(servidor, /marcador: 'Marcador del mundo'/)
})

test('solo el dueño, y la edición del alumno no la tiene (ni vista, ni sección, ni página, ni API)', () => {
  assert.equal(canAccessRoute('/mundo/marcador', 'owner'), true)
  assert.equal(canAccessRoute('/mundo/marcador', 'admin'), false)
  assert.equal(canAccessRoute('/mundo/marcador', 'member'), false)
  assert.ok(!(VISTAS_CLIENTE as readonly string[]).includes('marcador'))
  assert.equal(vistaPermitidaEnCliente('marcador', true), false)
  assert.ok(!(SECCIONES_PANEL_CLIENTE as readonly string[]).includes('marcador'))
  assert.equal(seccionPanelPermitida('marcador', true), false)
  assert.ok(!(PAGINAS_CLIENTE as readonly string[]).some(p => p === '/mundo' || p.startsWith('/mundo/')))
  assert.ok(!(APIS_CLIENTE as readonly string[]).some(a => a.startsWith('/api/mundo')))
  const tools = leer('server/src/cabina/tools.ts')
  assert.doesNotMatch(/export const SECCIONES_PANEL_CLIENTE = \[([^\]]*)\]/.exec(tools)![1], /'marcador'/)
  // El catálogo inglés tiene los textos nuevos de la navegación.
  const en = JSON.parse(leer('server/src/i18n/en.json')) as Record<string, string>
  for (const k of ['Marcador del mundo', 'Marcador · quién predice mejor el mundo', 'Mercado, IA y simulación contra la realidad: quién predice mejor el mundo']) assert.ok(en[k], k)
})

test('el estado de la rutina vive en la carpeta de datos del mundo (la misma regla que DIR_MUNDO), fuera del laboratorio', () => {
  const antes = process.env.ARBRAIN_MUNDO_DIR
  try {
    for (const v of [undefined, '/tmp/mundo-prueba']) {
      if (v === undefined) delete process.env.ARBRAIN_MUNDO_DIR; else process.env.ARBRAIN_MUNDO_DIR = v
      assert.equal(dirEstado(process.env), path.join(DIR_MUNDO(), 'marcador'))
    }
  } finally { if (antes === undefined) delete process.env.ARBRAIN_MUNDO_DIR; else process.env.ARBRAIN_MUNDO_DIR = antes }
})

// La rutina y su mapa viven en la instalación original (server/src/daniel y docs no viajan a la copia del alumno).
const original = existsSync(path.join(process.cwd(), 'server/src/daniel/crons.ts'))
test('la rutina diaria mundo-resoluciones corre el script de resoluciones y está en su mapa', { skip: !original && 'instalación sin crons propios' }, () => {
  const directos = leer('server/src/daniel/scripts-directos.ts')
  assert.match(directos, /'mundo-resoluciones': \{\s*cmd: process\.execPath,\s*args: \[path\.join\(REPO_ROOT, 'arbrain\/scripts\/mundo\/resoluciones\.mjs'\)\]/)
  const crons = leer('server/src/daniel/crons.ts')
  assert.match(crons, /\n {2}migrateToV88\(\)\n/, 'la migración corre al arrancar')
  assert.match(crons, /function migrateToV88\(\): void \{\n {2}if \(taskExists\('mundo-resoluciones'\)\) return\n {2}const schedule = '15 7 \* \* \*'/)
  assert.ok(existsSync(path.join(process.cwd(), 'scripts/mundo/resoluciones.mjs')))
  assert.match(leer('src/features/rutinas/catalogo.ts'), /'mundo-resoluciones': \{ categoria: 'contenido', nombre: 'El marcador del mundo'/)
  assert.match(leer('src/shared/constants/cron-taxonomy.ts'), /'mundo-resoluciones': \{ categoria: 'inteligencia'/)
  const mapa = path.join(process.cwd(), '..', 'docs/business-os/system-map.md')
  if (existsSync(mapa)) assert.match(readFileSync(mapa, 'utf8'), /\| `mundo-resoluciones` \| Diario 7:15 \(v88/)
})
