import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pasosVisibles, PASOS, PASOS_REACEPTACION } from '../../src/features/primer-arranque/lib/pasos'
import { alternarIdioma, conPrincipal, detectaVoces, faltantes, localeVoz, normalizarPreferenciaVoz, ofreceInstalar, plataformaDeServidor, preseleccion } from '../../src/features/asistente-voz/lib/asistente'
import { guardarPreferenciaVoz, leerPreferenciaVoz, rutaPreferenciaVoz } from '../../src/features/asistente-voz/lib/preferencia-servidor'
import { guardarIdioma, rutaIdioma } from '../../src/lib/idioma-servidor'
import { elegirVozLector, langDeRespaldoLector, vozDelLector } from '../../src/features/chat/lib/chat-speech'
import { dondeAgregarVoz, vozPreferidaDe } from '../../src/features/chat/lib/voz-sistema'

const raiz = path.resolve(import.meta.dirname, '../..')
const fuente = (rel: string) => readFileSync(path.join(raiz, rel), 'utf8')

test('el paso «idioma» va justo después de la bienvenida en todas las plataformas; la re-aceptación corta no lo trae', () => {
  assert.equal(PASOS[1], 'idioma')
  for (const m of [false, true]) for (const cu of [false, true]) assert.ok(pasosVisibles(m, cu).includes('idioma'))
  assert.ok(!(PASOS_REACEPTACION as readonly string[]).includes('idioma'))
  assert.deepEqual(pasosVisibles(false, false, true), ['legal', 'autonomia'])
})

test('instalar solo se ofrece en Windows; Mac detecta y abre sus ajustes de voz; Linux explica dónde agregarla', () => {
  assert.equal(ofreceInstalar('win32'), true)
  for (const p of ['darwin', 'linux', '']) assert.equal(ofreceInstalar(p), false)
  assert.deepEqual(['win32', 'darwin', 'linux', ''].map(detectaVoces), [true, true, false, false])
  const sinNada = { 'es-MX': { voz: false, ocr: false }, 'en-US': { voz: true, ocr: true } } as never
  assert.deepEqual(faltantes('win32', sinNada, ['es-MX', 'en-US']), ['es-MX'])
  assert.deepEqual(faltantes('darwin', { 'es-MX': { voz: false, ocr: true } } as never, ['es-MX']), ['es-MX'], 'en Mac falta la voz aunque el OCR venga con el sistema')
  assert.deepEqual(faltantes('linux', sinNada, ['es-MX']), [], 'en Linux no hay detección')
  assert.deepEqual(faltantes('win32', null, ['es-MX']), [], 'sin detección no se inventa lo que falta')
  assert.equal(plataformaDeServidor('darwin'), 'mac')
  assert.match(dondeAgregarVoz('mac'), /Contenido hablado/)
  assert.match(dondeAgregarVoz('linux'), /speech-dispatcher/)
  const ui = fuente('src/features/asistente-voz/components/AsistenteIdiomaVoz.tsx')
  assert.match(ui, /instalable \?[\s\S]*data-instalar-voz[\s\S]*data-mas-tarde-voz[\s\S]*: mac && deteccion \?[\s\S]*abrirPanel\('voz_sistema'\)[\s\S]*data-revisar-voz[\s\S]*data-mas-tarde-voz[\s\S]*: \([\s\S]*dondeAgregarVoz/)
  assert.match(fuente('src-tauri/src/permisos.rs'), /"voz_sistema" => "x-apple\.systempreferences:com\.apple\.preference\.universalaccess\?SpokenContent"/)
})

test('la preselección es el idioma de la app, pero lo guardado manda y nada se deduce después', () => {
  assert.deepEqual(preseleccion(null, 'es'), ['es-MX'])
  assert.deepEqual(preseleccion(null, 'en'), ['en-US'])
  assert.deepEqual(preseleccion({ idiomas: ['pt-BR', 'es-ES'], pendiente: false }, 'en'), ['pt-BR', 'es-ES'])
  assert.deepEqual(alternarIdioma(['es-MX'], 'es-MX'), ['es-MX'], 'siempre queda al menos uno')
  assert.deepEqual(alternarIdioma(['es-MX'], 'fr-FR'), ['es-MX', 'fr-FR'])
  assert.deepEqual(conPrincipal(['es-MX', 'fr-FR'], 'fr-FR'), ['fr-FR', 'es-MX'])
})

test('la lista blanca de la web es la misma del daemon: un locale fuera de ella no se guarda', () => {
  assert.equal(localeVoz('EN-us'), 'en-US')
  assert.equal(localeVoz('ja-JP'), null)
  assert.equal(localeVoz("es-MX'; Remove-Item"), null)
  assert.equal(normalizarPreferenciaVoz({ idiomas: ['ja-JP'] }), null)
  assert.deepEqual(normalizarPreferenciaVoz({ idiomas: ['en-US', 'ja-JP', 'en-us'], pendiente: true }), { idiomas: ['en-US'], pendiente: true })
  const ruta = fuente('src/app/api/voz-idiomas/route.ts')
  assert.match(ruta, /soloAppCliente\(request, true\)/)
  assert.match(fuente('src/lib/edicion.ts'), /'\/api\/voz-idiomas'/)
})

test('idiomas-voz.json se guarda aparte de idioma.json: cambiar uno no toca el otro', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'arbrain-voz-'))
  const antes = process.env.ARBRAIN_CONFIG_DIR
  process.env.ARBRAIN_CONFIG_DIR = dir
  try {
    guardarIdioma('es')
    guardarPreferenciaVoz({ idiomas: ['en-US', 'pt-BR'], pendiente: true })
    assert.notEqual(rutaPreferenciaVoz(), rutaIdioma())
    assert.equal(JSON.parse(readFileSync(rutaIdioma(), 'utf8')).idioma, 'es')
    assert.deepEqual(leerPreferenciaVoz(), { idiomas: ['en-US', 'pt-BR'], pendiente: true })
    guardarIdioma('en')
    assert.deepEqual(leerPreferenciaVoz()?.idiomas, ['en-US', 'pt-BR'], 'cambiar el idioma de la app no cambia la voz')
    guardarPreferenciaVoz({ idiomas: ['es-ES'] })
    assert.equal(JSON.parse(readFileSync(rutaIdioma(), 'utf8')).idioma, 'en', 'cambiar la voz no cambia el idioma de la app')
    assert.throws(() => guardarPreferenciaVoz({ idiomas: ['xx-YY'] }))
    assert.deepEqual(leerPreferenciaVoz()?.idiomas, ['es-ES'])
  } finally {
    if (antes === undefined) delete process.env.ARBRAIN_CONFIG_DIR
    else process.env.ARBRAIN_CONFIG_DIR = antes
    rmSync(dir, { recursive: true, force: true })
  }
})

const v = (name: string, lang: string, extra: { localService?: boolean } = {}) => ({ name, lang, localService: true, ...extra })
const VOCES = [
  v('Microsoft Sabina - Spanish (Mexico)', 'es-MX'),
  v('Microsoft Helena - Spanish (Spain)', 'es-ES'),
  v('Microsoft Zira - English (United States)', 'en-US'),
  v('Microsoft Hazel Online (Natural) - English (United Kingdom)', 'en-GB'),
  v('Microsoft Maria - Portuguese (Brazil)', 'pt-BR'),
]
const base = { ingles: false, apple: false, ios: false, idiomas: ['es-MX'] }

test('voz en-US con la app en español: el lector elige la voz en-US', () => {
  assert.equal(elegirVozLector(VOCES, { ...base, preferencia: 'en-US' })?.lang, 'en-US')
  assert.equal(elegirVozLector(VOCES, { ...base, preferencia: 'en-GB' })?.lang, 'en-GB')
  assert.equal(elegirVozLector(VOCES, { ...base, preferencia: 'pt-BR' })?.lang, 'pt-BR')
  assert.equal(elegirVozLector(VOCES, { ...base, preferencia: 'es-ES' })?.lang, 'es-ES')
  assert.equal(elegirVozLector(VOCES, { ...base, preferencia: 'fr-FR' }), null, 'sin voz de ese idioma, el sistema decide con lang')
})

test('sin preferencia de voz el lector se porta como antes (respaldo en español)', () => {
  assert.equal(elegirVozLector(VOCES, { ...base, preferencia: null })?.lang, 'es-MX')
  assert.equal(elegirVozLector(VOCES, { ...base, ingles: true, preferencia: null })?.lang, 'en-GB', 'app en inglés: la mejor inglesa, como siempre')
  const apple = [v('Juan (Enhanced)', 'es-MX'), v('Paulina', 'es-MX')]
  assert.equal(elegirVozLector(apple, { ...base, apple: true, preferencia: null })?.name, 'Juan (Enhanced)')
  assert.equal(elegirVozLector(apple, { ...base, apple: true, preferencia: 'es-ES' }), null, 'Juan es de México')
  assert.equal(vozPreferidaDe('en-US,es-MX'), 'en-US')
  assert.equal(vozPreferidaDe(undefined), null)
  assert.equal(vozPreferidaDe('<script>'), null)
  const motor = fuente('src/features/chat/lib/chat-speech.ts')
  assert.match(motor, /u\.lang = langDeRespaldoLector\(\)/)
  assert.match(motor, /langDeRespaldoLector = \(\): string => vozPreferidaDocumento\(\) \?\? idiomaDeRespaldo\(idiomasSistema\(\), esApple\)/)
  assert.match(fuente('src/app/layout.tsx'), /data-voz=\{voz\}/)
})

test('Ajustes › Voz y el lector del chat eligen la misma voz: la del idioma de voz, no la de la app', () => {
  const g = globalThis as { document?: unknown }
  const previo = g.document
  g.document = { documentElement: { getAttribute: (n: string) => (n === 'data-voz' ? 'en-US,es-MX' : null) } }
  try {
    assert.equal(vozDelLector(VOCES)?.lang, 'en-US', 'app en español, voz en-US: suena en inglés')
    assert.equal(langDeRespaldoLector(), 'en-US')
  } finally {
    if (previo === undefined) delete g.document
    else g.document = previo
  }
  assert.equal(vozDelLector(VOCES)?.lang, 'es-MX', 'sin preferencia, el respaldo en español')
  const panel = fuente('src/features/primer-arranque/components/PanelVoz.tsx')
  assert.match(panel, /import \{ langDeRespaldoLector, vozDelLector \} from '@\/features\/chat\/lib\/chat-speech'/)
  assert.doesNotMatch(panel, /mejorVozEspanol|mejorVozIngles|function vozDelLector/)
  assert.match(fuente('src/features/chat/lib/chat-speech.ts'), /private currentVoice\(\)[\s\S]{0,120}return vozDelLector\(this\.synth\.getVoices\(\)\)/)
})

test('Ajustes › Idioma abre el asistente cuando quieras (solo en la edición cliente)', () => {
  const modal = fuente('src/features/configuracion/components/ModalAjustes.tsx')
  assert.match(modal, /seccion === 'idioma' && esEdicionCliente\(\) && <EntradaAsistenteVoz \/>/)
  const entrada = fuente('src/features/asistente-voz/components/EntradaAsistenteVoz.tsx')
  assert.match(entrada, /data-abrir-asistente-voz/)
  assert.match(entrada, /data-aviso-voz-pendiente/)
  const bienvenida = fuente('src/features/primer-arranque/components/PrimerArranque.tsx')
  assert.match(bienvenida, /paso === 'idioma' && voz && !demo\) \{ const fallo = await guardarIdiomasVoz\(voz\)/)
})
