import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { capacidadesFaltantes, capacidadWindows, estadoLocales, localeVoz, LOCALES_VOZ, normalizarPreferenciaVoz, ordenElevada, parsearDeteccion, parsearVocesMac } from './voz-idiomas-lista.js'
import { codificarPs, crearVozIdiomas, generacionVoces, idiomasVozGuardados, PS_DETECTAR, PS_LANZAR_ELEVADO, type Ejecutar } from './voz-idiomas.js'

const decodificar = (b64: string) => Buffer.from(b64, 'base64').toString('utf16le')

const SIN_ES_MX = JSON.stringify({ sapi: ['en-US'], winrt: ['en-US'], ocr: ['en-US'] })
const CON_ES_MX = JSON.stringify({ sapi: ['es-MX', 'en-US'], winrt: ['es-MX', 'es-MX', 'en-US'], ocr: ['es-MX', 'en-US'] })

function falso(detecciones: string[], lanzar: Awaited<ReturnType<Ejecutar>> = { codigo: 0, salida: '', error: '' }) {
  const llamadas: Array<{ archivo: string; script: string; env?: NodeJS.ProcessEnv }> = []
  const ejecutar: Ejecutar = async (archivo, args, op) => {
    expect(archivo).toMatch(/^[A-Za-z]:\\.*\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/)
    for (const k of Object.keys(op.env ?? {})) expect(k).not.toMatch(/TOKEN|PASE|SECRET|KEY/i)
    const script = args[args.length - 1]
    llamadas.push({ archivo, script, env: op.env })
    if (script === PS_DETECTAR) return { codigo: 0, salida: detecciones.length > 1 ? detecciones.shift()! : detecciones[0], error: '' }
    return lanzar
  }
  const lanzamientos = () => llamadas.filter((l) => l.script === PS_LANZAR_ELEVADO)
  return { ejecutar, llamadas, lanzamientos }
}

describe('lista blanca de voces', () => {
  it('acepta solo los locales de la lista, en su forma canónica', () => {
    expect(LOCALES_VOZ.map((l) => l.id)).toEqual(['es-MX', 'es-ES', 'en-US', 'en-GB', 'pt-BR', 'fr-FR', 'de-DE', 'it-IT'])
    expect(localeVoz('ES-mx')).toBe('es-MX')
    expect(localeVoz(' en-us ')).toBe('en-US')
    for (const malo of ['es-AR', "es-MX'; Remove-Item C:\\", 'es-MX;calc', '', 'es', 42, null, undefined]) expect(localeVoz(malo)).toBeNull()
  })

  it('la preferencia guardada se limpia: sin duplicados ni locales ajenos; vacía cuenta como ausente', () => {
    expect(normalizarPreferenciaVoz({ idiomas: ['en-US', 'xx-YY', 'EN-us', 'es-MX'], pendiente: true })).toEqual({ idiomas: ['en-US', 'es-MX'], pendiente: true })
    expect(normalizarPreferenciaVoz({ idiomas: ['xx-YY'] })).toBeNull()
    expect(normalizarPreferenciaVoz({ idiomas: 'es-MX' })).toBeNull()
    expect(normalizarPreferenciaVoz(null)).toBeNull()
  })
})

describe('orden elevada', () => {
  it('lleva solo las capacidades pedidas, se instala solo lo que falta y no usa Bypass ni iex', () => {
    const orden = ordenElevada([capacidadWindows('es-MX', 'voz'), capacidadWindows('es-MX', 'ocr')])
    expect(orden).toContain("@('Language.TextToSpeech~~~es-MX~0.0.1.0','Language.OCR~~~es-MX~0.0.1.0')")
    expect(orden).toMatch(/if \(\$c\.State -ne 'Installed'\) \{ Add-WindowsCapability -Online -Name \$n/)
    expect(orden.match(/~~~/g)).toHaveLength(2)
    for (const s of [orden, PS_LANZAR_ELEVADO, PS_DETECTAR]) expect(s).not.toMatch(/Bypass|iex|Invoke-Expression|-File\b|\.ps1/i)
    expect(decodificar(codificarPs(orden))).toBe(orden)
  })

  it('rechaza cualquier capacidad fuera de la lista blanca', () => {
    expect(() => ordenElevada(["Language.TextToSpeech~~~es-MX~0.0.1.0'); calc; ('"])).toThrow(/lista blanca/)
    expect(() => ordenElevada(['Language.TextToSpeech~~~es-AR~0.0.1.0'])).toThrow(/lista blanca/)
    expect(() => ordenElevada([])).toThrow()
  })

  it('el lanzador pide UAC con Start-Process -Verb RunAs y solo acepta la orden codificada', () => {
    expect(PS_LANZAR_ELEVADO).toMatch(/Start-Process -FilePath \$ps -Verb RunAs -Wait -PassThru/)
    expect(PS_LANZAR_ELEVADO).toMatch(/'-EncodedCommand', \$env:ARBRAIN_VOZ_ORDEN/)
    expect(PS_LANZAR_ELEVADO).toMatch(/-notmatch '\^\[A-Za-z0-9\+\/=\]\+\$'/)
    expect(PS_LANZAR_ELEVADO).toMatch(/GetFolderPath\('System'\)/)
  })
})

describe('detección', () => {
  it('lee la salida de PowerShell aunque traiga BOM o líneas de ruido, y un solo valor como lista', () => {
    expect(parsearDeteccion(`aviso cualquiera\r\n\uFEFF${CON_ES_MX}\r\n`)).toEqual({ sapi: ['es-MX', 'en-US'], winrt: ['es-MX', 'es-MX', 'en-US'], ocr: ['es-MX', 'en-US'] })
    expect(parsearDeteccion('{"sapi":"es-MX","winrt":[],"ocr":null}')).toEqual({ sapi: ['es-MX'], winrt: [], ocr: [] })
    expect(parsearDeteccion('{"sapi":["es-MX; rm"],"winrt":[],"ocr":[]}')?.sapi).toEqual([])
    expect(parsearDeteccion('nada')).toBeNull()
    expect(parsearDeteccion('{roto')).toBeNull()
  })

  it('la voz exige el locale exacto (en SAPI o en WinRT); el OCR basta con el mismo idioma', () => {
    const d = parsearDeteccion(CON_ES_MX)!
    const e = estadoLocales(d, ['es-MX', 'es-ES', 'pt-BR'])
    expect(e).toEqual({ 'es-MX': { voz: true, ocr: true }, 'es-ES': { voz: false, ocr: true }, 'pt-BR': { voz: false, ocr: false } })
    expect(capacidadesFaltantes(e)).toEqual(['Language.TextToSpeech~~~es-ES~0.0.1.0', 'Language.TextToSpeech~~~pt-BR~0.0.1.0', 'Language.OCR~~~pt-BR~0.0.1.0'])
    expect(estadoLocales({ sapi: [], winrt: ['fr-FR'], ocr: [] }, ['fr-FR'])['fr-FR']).toEqual({ voz: true, ocr: false })
  })
})

describe('rutas del daemon /voz-idiomas', () => {
  it('un locale fuera de la lista blanca se rechaza con un error que dice qué elegir, sin lanzar PowerShell', async () => {
    const f = falso([SIN_ES_MX])
    const v = crearVozIdiomas({ plataforma: 'win32', ejecutar: f.ejecutar })
    for (const idiomas of [['es-AR'], ["es-MX'; calc; '"], [], 'es-MX', undefined]) {
      const r = await v.atender('POST', '/voz-idiomas/instalar', { idiomas }, true)
      expect(r?.status).toBe(400)
      expect(r?.cuerpo.code).toBe('idioma_no_permitido')
      expect(String(r?.cuerpo.error)).toMatch(/es-MX, es-ES, en-US/)
    }
    expect(f.llamadas).toHaveLength(0)
  })

  it('sin el secreto de la app no instala nada (403), y fuera de Windows no hay nada que instalar (409)', async () => {
    const f = falso([SIN_ES_MX])
    expect((await crearVozIdiomas({ plataforma: 'win32', ejecutar: f.ejecutar }).atender('POST', '/voz-idiomas/instalar', { idiomas: ['es-MX'] }, false))?.status).toBe(403)
    for (const plataforma of ['darwin', 'linux']) {
      const v = crearVozIdiomas({ plataforma, ejecutar: f.ejecutar })
      const r = await v.atender('POST', '/voz-idiomas/instalar', { idiomas: ['es-MX'] }, true)
      expect(r?.status).toBe(409)
      expect(r?.cuerpo.code).toBe('no_aplica')
    }
    expect((await crearVozIdiomas({ plataforma: 'linux', ejecutar: f.ejecutar }).atender('GET', '/voz-idiomas', {}, false))?.cuerpo).toMatchObject({ plataforma: 'linux', instalable: false, deteccion: null })
    expect(f.llamadas).toHaveLength(0)
  })

  it('en macOS detecta las voces con say, sin PowerShell ni tokens; el OCR viene con el sistema y no instala nada', async () => {
    const SAY = 'Albert              en_US    # Hello! My name is Albert.\nMónica              es_ES    # ¡Hola! Me llamo Mónica.\nSoumya              kn_IN    # Hello!\n'
    expect(parsearVocesMac(SAY)).toEqual(['en-US', 'es-ES', 'kn-IN'])
    const llamadas: Array<{ archivo: string; args: string[]; env?: NodeJS.ProcessEnv }> = []
    const ejecutar: Ejecutar = async (archivo, args, op) => { llamadas.push({ archivo, args, env: op.env }); return { codigo: 0, salida: SAY, error: '' } }
    const v = crearVozIdiomas({ plataforma: 'darwin', ejecutar, env: { PATH: '/usr/bin', OPENCLAW_GATEWAY_TOKEN: 'x', ARBRAIN_PASE_AGENTE: 'y' } })
    const r = await v.atender('GET', '/voz-idiomas', {}, false)
    expect(r?.cuerpo).toMatchObject({ plataforma: 'darwin', instalable: false })
    const d = r?.cuerpo.deteccion as Record<string, unknown>
    expect(d['es-ES']).toEqual({ voz: true, ocr: true })
    expect(d['es-MX']).toEqual({ voz: false, ocr: true })
    expect(llamadas).toEqual([{ archivo: '/usr/bin/say', args: ['-v', '?'], env: { PATH: '/usr/bin' } }])
    const fallo: Ejecutar = async () => ({ codigo: 1, salida: '', error: 'x' })
    expect((await crearVozIdiomas({ plataforma: 'darwin', ejecutar: fallo }).atender('GET', '/voz-idiomas', {}, false))?.cuerpo.deteccion).toBeNull()
  })

  it('idempotente: si ya está todo, responde «nada que instalar» y no pide administrador', async () => {
    const f = falso([CON_ES_MX])
    const r = await crearVozIdiomas({ plataforma: 'win32', ejecutar: f.ejecutar }).atender('POST', '/voz-idiomas/instalar', { idiomas: ['es-MX'] }, true)
    expect(r?.status).toBe(200)
    expect(r?.cuerpo).toMatchObject({ nadaQueInstalar: true, instalacion: { estado: 'listo', idiomas: ['es-MX'] } })
    expect(f.lanzamientos()).toHaveLength(0)
  })

  it('instala solo lo que falta, una vez aunque se pida dos veces, y el estado sale de volver a detectar', async () => {
    const f = falso([SIN_ES_MX, CON_ES_MX])
    const v = crearVozIdiomas({ plataforma: 'win32', ejecutar: f.ejecutar, env: { PATH: 'x', SystemRoot: 'D:\\Win', OPENCLAW_GATEWAY_TOKEN: 'secreto', ARBRAIN_PASE_AGENTE: 'pase' } })
    const r = await v.atender('POST', '/voz-idiomas/instalar', { idiomas: ['es-MX', 'en-US'] }, true)
    expect(r?.status).toBe(202)
    expect(r?.cuerpo.instalacion).toMatchObject({ estado: 'instalando', idiomas: ['es-MX', 'en-US'] })
    expect((await v.atender('POST', '/voz-idiomas/instalar', { idiomas: ['es-MX'] }, true))?.status).toBe(202)
    await v.esperar()
    expect(f.lanzamientos()).toHaveLength(1)
    const env = f.lanzamientos()[0].env!
    expect(env.PATH).toBe('x')
    expect(env.OPENCLAW_GATEWAY_TOKEN).toBeUndefined()
    expect(env.ARBRAIN_PASE_AGENTE).toBeUndefined()
    expect(f.llamadas.every((l) => l.archivo === 'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')).toBe(true)
    expect(decodificar(env.ARBRAIN_VOZ_ORDEN!)).toBe(ordenElevada(['Language.TextToSpeech~~~es-MX~0.0.1.0', 'Language.OCR~~~es-MX~0.0.1.0']))
    expect((await v.atender('GET', '/voz-idiomas/instalar', {}, false))?.cuerpo.instalacion).toMatchObject({ estado: 'listo' })
  })

  it('dos POST simultáneos (doble clic) mientras se detecta lanzan un solo UAC', async () => {
    const f = falso([SIN_ES_MX, CON_ES_MX])
    const v = crearVozIdiomas({ plataforma: 'win32', ejecutar: f.ejecutar })
    const [a, b] = await Promise.all([
      v.atender('POST', '/voz-idiomas/instalar', { idiomas: ['es-MX'] }, true),
      v.atender('POST', '/voz-idiomas/instalar', { idiomas: ['es-MX'] }, true),
    ])
    expect([a?.status, b?.status]).toEqual([202, 202])
    await v.esperar()
    expect(f.lanzamientos()).toHaveLength(1)
    expect((await v.atender('GET', '/voz-idiomas/instalar', {}, false))?.cuerpo.instalacion).toMatchObject({ estado: 'listo' })
  })

  it('al quedar lista una voz sube la generación, para que la voz del host se reinicie y la vea', async () => {
    const antes = generacionVoces()
    const f = falso([SIN_ES_MX, CON_ES_MX])
    const v = crearVozIdiomas({ plataforma: 'win32', ejecutar: f.ejecutar })
    await v.atender('POST', '/voz-idiomas/instalar', { idiomas: ['es-MX'] }, true)
    expect(generacionVoces()).toBe(antes)
    await v.esperar()
    expect(generacionVoces()).toBe(antes + 1)
    const g = falso([SIN_ES_MX], { codigo: 1223, salida: '', error: 'uac_rechazado' })
    const w = crearVozIdiomas({ plataforma: 'win32', ejecutar: g.ejecutar })
    await w.atender('POST', '/voz-idiomas/instalar', { idiomas: ['es-MX'] }, true)
    await w.esperar()
    expect(generacionVoces()).toBe(antes + 1)
  })

  it('si la persona rechaza el UAC, el error lo dice y ofrece Reintentar y Más tarde', async () => {
    const f = falso([SIN_ES_MX], { codigo: 1223, salida: '', error: 'uac_rechazado\r\n' })
    const v = crearVozIdiomas({ plataforma: 'win32', ejecutar: f.ejecutar })
    await v.atender('POST', '/voz-idiomas/instalar', { idiomas: ['es-MX'] }, true)
    await v.esperar()
    const i = (await v.atender('GET', '/voz-idiomas/instalar', {}, false))?.cuerpo.instalacion as { estado: string; code: string; error: string }
    expect(i).toMatchObject({ estado: 'fallo', code: 'uac_rechazado' })
    expect(i.error).toMatch(/Reintentar/)
    expect(i.error).toMatch(/Más tarde/)
  })

  it('no confía en el código de salida: 0 sin la voz es fallo, y 1 con la voz es listo', async () => {
    const a = falso([SIN_ES_MX], { codigo: 0, salida: '', error: '' })
    const va = crearVozIdiomas({ plataforma: 'win32', ejecutar: a.ejecutar })
    await va.atender('POST', '/voz-idiomas/instalar', { idiomas: ['es-MX'] }, true)
    await va.esperar()
    expect((await va.atender('GET', '/voz-idiomas/instalar', {}, false))?.cuerpo.instalacion).toMatchObject({ estado: 'fallo', code: 'no_instalo' })

    const b = falso([SIN_ES_MX, CON_ES_MX], { codigo: 1, salida: '', error: 'algo' })
    const vb = crearVozIdiomas({ plataforma: 'win32', ejecutar: b.ejecutar })
    await vb.atender('POST', '/voz-idiomas/instalar', { idiomas: ['es-MX'] }, true)
    await vb.esperar()
    expect((await vb.atender('GET', '/voz-idiomas/instalar', {}, false))?.cuerpo.instalacion).toMatchObject({ estado: 'listo' })
  })

  it('GET /voz-idiomas en Windows dice qué voz y qué OCR hay por cada locale de la lista', async () => {
    const f = falso([CON_ES_MX])
    const r = await crearVozIdiomas({ plataforma: 'win32', ejecutar: f.ejecutar }).atender('GET', '/voz-idiomas', {}, false)
    expect(r?.cuerpo).toMatchObject({ plataforma: 'win32', instalable: true, instalacion: { estado: 'inactivo' } })
    expect((r?.cuerpo.deteccion as Record<string, unknown>)['es-MX']).toEqual({ voz: true, ocr: true })
    expect((r?.cuerpo.deteccion as Record<string, unknown>)['fr-FR']).toEqual({ voz: false, ocr: false })
  })
})

describe('idiomas-voz.json para la voz del host', () => {
  it('lee la preferencia de la carpeta de configuración y descarta lo que no esté en la lista', () => {
    const dir = mkdtempSync(join(tmpdir(), 'idiomas-voz-'))
    expect(idiomasVozGuardados(dir)).toEqual([])
    writeFileSync(join(dir, 'idiomas-voz.json'), `\uFEFF${JSON.stringify({ idiomas: ['en-US', 'zz-ZZ', 'es-MX'] })}`)
    expect(idiomasVozGuardados(dir)).toEqual(['en-US', 'es-MX'])
    writeFileSync(join(dir, 'idiomas-voz.json'), '{roto')
    expect(idiomasVozGuardados(dir)).toEqual([])
  })
})
