import { afterAll, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WarmSpeech, type MarcaVoz } from './speech.js'
import { wavPcm16 } from '../voice.js'

const dir = mkdtempSync(join(tmpdir(), 'voz-host-'))
const falso = join(dir, 'sayd-falso.mjs')
const trama = (id: number, tasa: number, datos: Buffer) => { const c = Buffer.alloc(12); c.writeUInt32LE(id, 0); c.writeUInt32LE(datos.length, 4); c.writeUInt32LE(tasa, 8); return Buffer.concat([c, datos]) }
writeFileSync(falso, `import { createInterface } from 'node:readline'
const trama = ${trama.toString()}
createInterface({ input: process.stdin }).on('line', l => {
  const p = JSON.parse(l)
  if (p.cancel) return
  if (p.text === 'falla') return process.stdout.write(trama(p.id, 0, Buffer.from('sin voz instalada')))
  if (p.text === 'idiomas') { process.stdout.write(trama(p.id, 22050, Buffer.from(process.pid + '|' + process.env.ARBRAIN_VOZ_IDIOMAS))); return process.stdout.write(trama(p.id, 0, Buffer.alloc(0))) }
  const pcm = Buffer.alloc(8820); for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(i % 200, i)
  process.stdout.write(trama(p.id, 22050, pcm.subarray(0, 4000)))
  if (p.marcas) { const m = Buffer.alloc(12); m.writeUInt32LE(0, 0); m.writeUInt32LE(4, 4); m.writeUInt32LE(2000, 8); process.stdout.write(trama(p.id, 1, m)) }
  process.stdout.write(trama(p.id, 22050, pcm.subarray(4000)))
  process.stdout.write(trama(p.id, 0, Buffer.alloc(0)))
})
`)

async function leer(body: ReadableStream<Uint8Array>) {
  const partes: Buffer[] = []
  const lector = body.getReader()
  for (;;) { const { done, value } = await lector.read(); if (done) break; partes.push(Buffer.from(value)) }
  return Buffer.concat(partes)
}

describe('voz del host: el proceso de voz es intercambiable (macOS sayd, Windows SAPI)', () => {
  const voz = new WarmSpeech({ exe: process.execPath, args: [falso] })
  afterAll(() => voz.close())

  it('entrega la frecuencia, el PCM completo y las marcas de palabra en orden', async () => {
    const marcas: MarcaVoz[] = []
    const audio = await voz.stream('hola', 1, new AbortController().signal, m => marcas.push(m))
    const pcm = await leer(audio.body)
    expect(audio.sampleRate).toBe(22050)
    expect(pcm.length).toBe(8820)
    expect(marcas).toEqual([{ desde: 0, largo: 4, muestra: 2000 }])
  })

  it('un mensaje de error del proceso de voz rechaza la petición con su texto', async () => {
    await expect(voz.stream('falla', 1, new AbortController().signal)).rejects.toThrow(/sin voz instalada/)
  })

  it('se recupera después del error: el siguiente pedido arranca un proceso nuevo', async () => {
    const audio = await voz.stream('otra vez', 1, new AbortController().signal)
    expect((await leer(audio.body)).length).toBe(8820)
  })
})

describe('voz del host: el proceso lee con los idiomas de voz de la persona, no con el de la app', () => {
  let idiomas = 'en-US,es-MX'
  const voz = new WarmSpeech({ exe: process.execPath, args: [falso] }, () => idiomas)
  afterAll(() => voz.close())
  const pedir = async () => (await leer((await voz.stream('idiomas', 1, new AbortController().signal)).body)).toString().split('|')

  it('pasa la preferencia en ARBRAIN_VOZ_IDIOMAS y reusa el proceso mientras no cambie', async () => {
    const [pid, env] = await pedir()
    expect(env).toBe('en-US,es-MX')
    expect((await pedir())[0]).toBe(pid)
  })

  it('si la preferencia cambia, el siguiente pedido arranca un proceso con la nueva; sin preferencia va vacía', async () => {
    const [pid] = await pedir()
    idiomas = 'es-ES'
    const [pid2, env2] = await pedir()
    expect(pid2).not.toBe(pid)
    expect(env2).toBe('es-ES')
    idiomas = ''
    expect((await pedir())[1]).toBe('')
  })

  it('tras instalar una voz (otra generación) se reinicia aunque la preferencia no cambie', async () => {
    let generacion = 0
    const v = new WarmSpeech({ exe: process.execPath, args: [falso] }, () => 'en-US', () => generacion)
    try {
      const pedirV = async () => (await leer((await v.stream('idiomas', 1, new AbortController().signal)).body)).toString().split('|')
      const [pid] = await pedirV()
      expect((await pedirV())[0]).toBe(pid)
      generacion++
      const [pid2, env2] = await pedirV()
      expect(pid2).not.toBe(pid)
      expect(env2).toBe('en-US')
    } finally { v.close() }
  })

  it('SaydWindows.cs elige por ARBRAIN_VOZ_IDIOMAS (locale exacto, luego el mismo idioma) antes del respaldo en español', () => {
    const cs = readFileSync(new URL('../../manos-windows/src/SaydWindows.cs', import.meta.url), 'utf8')
    const elegir = cs.slice(cs.indexOf('static void ElegirVoz'), cs.indexOf('static void Sintetizar'))
    const porIdioma = elegir.indexOf('PorIdioma(voces, Environment.GetEnvironmentVariable("ARBRAIN_VOZ_IDIOMAS"))')
    expect(porIdioma).toBeGreaterThan(elegir.indexOf('ARBRAIN_VOZ"'))
    expect(porIdioma).toBeLessThan(elegir.indexOf('TwoLetterISOLanguageName == "es"'))
    expect(elegir).toMatch(/string\.Equals\(v\.Culture\.Name, tag, StringComparison\.OrdinalIgnoreCase\)[\s\S]*TwoLetterISOLanguageName, lengua/)
  })
})

describe.skipIf(process.platform !== 'win32')('voz del host en Windows (SAPI real)', () => {
  const voz = new WarmSpeech()
  afterAll(() => voz.close())

  it('sintetiza "hola, soy Levy" a un WAV válido de más de 0,3 s, con una marca por palabra', async () => {
    const texto = 'hola, soy Levy'
    const marcas: MarcaVoz[] = []
    const audio = await voz.stream(texto, 1, AbortSignal.timeout(60_000), m => marcas.push(m))
    const pcm = await leer(audio.body)
    const wav = wavPcm16(pcm, audio.sampleRate)
    const ruta = join(dir, 'hola.wav')
    writeFileSync(ruta, wav)
    const w = readFileSync(ruta)
    expect(w.toString('latin1', 0, 4)).toBe('RIFF')
    expect(w.toString('latin1', 8, 12)).toBe('WAVE')
    expect(w.readUInt16LE(20)).toBe(1)
    expect(w.readUInt16LE(22)).toBe(1)
    expect(w.readUInt16LE(34)).toBe(16)
    const datos = w.readUInt32LE(40)
    expect(datos).toBe(w.length - 44)
    const segundos = datos / (w.readUInt32LE(28))
    expect(segundos).toBeGreaterThan(0.3)
    expect(segundos).toBeLessThan(10)
    expect(pcm.subarray(0, 4000).some(b => b !== 0)).toBe(true)
    expect(marcas.length).toBe(3)
    expect(marcas.map(m => texto.slice(m.desde, m.desde + m.largo))).toEqual(['hola', 'soy', 'Levy'])
    const muestras = marcas.map(m => m.muestra)
    expect([...muestras].sort((a, b) => a - b)).toEqual(muestras)
    expect(muestras.at(-1)!).toBeLessThan(pcm.length / 2)
  }, 120_000)

  it('una velocidad mayor dura menos que la normal', async () => {
    const duracion = async (v: number) => { const a = await voz.stream('esta es una frase de prueba para medir la velocidad de la voz', v, AbortSignal.timeout(60_000)); return (await leer(a.body)).length }
    const normal = await duracion(1), rapida = await duracion(2)
    expect(rapida).toBeLessThan(normal * 0.8)
  }, 120_000)

  it('cancelar a medias no deja la voz trabada: el siguiente pedido responde', async () => {
    const ac = new AbortController()
    const largo = await voz.stream('esta es una frase larga para poder cancelarla cuando ya empezó a sonar y comprobar que la voz sigue sana '.repeat(3), 1, ac.signal)
    const lector = largo.body.getReader()
    await lector.read()
    ac.abort()
    await lector.read().catch(() => {})
    const audio = await voz.stream('listo', 1, AbortSignal.timeout(60_000))
    expect((await leer(audio.body)).length).toBeGreaterThan(1000)
  }, 120_000)
})
