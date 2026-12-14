// Notas de voz adjuntas al chat (11 dic 2026, Daniel: «podértelo subir desde el teléfono. Me parece que ahora mismo no puedo»).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ACCEPT_AUDIO, MAX_BYTES_AUDIO, TAM_PARTE, adjuntosDeAudio, esArchivoDeAudio, formatoDuracion, partesDe, partirTexto,
  subirYTranscribirAudio, textoFase,
} from '../../src/features/chat/lib/audio-adjunto'
import { argsTrozos, leerEstado, recibirParte, type Transcriptor } from '../../src/features/chat/server/audio-adjunto'
import { MAX_TEXT_CHARACTERS, decodeTextAttachments, encodeTextAttachments } from '../../src/features/chat/lib/text-attachments'

test('acepta los audios de la grabadora del iPhone, WhatsApp y el navegador; no imágenes ni documentos', () => {
  for (const n of ['Paseo de los Mirlos 5.m4a', 'a.MP3', 'b.wav', 'c.webm', 'd.ogg', 'e.opus', 'f.aac', 'g.flac']) assert.ok(esArchivoDeAudio({ name: n, type: '' }), n)
  assert.ok(esArchivoDeAudio({ name: 'sin-extension', type: 'audio/x-m4a' }), 'Safari a veces solo da el tipo')
  for (const n of ['foto.jpg', 'estado.pdf', 'video.mov', 'notas.txt']) assert.ok(!esArchivoDeAudio({ name: n, type: '' }), n)
  assert.match(ACCEPT_AUDIO, /^audio\/\*/)
  for (const e of ['.m4a', '.mp3', '.wav', '.webm', '.ogg']) assert.ok(ACCEPT_AUDIO.includes(e), e)
})

test('partes de 8 MB y duraciones legibles', () => {
  assert.equal(partesDe(1), 1)
  assert.equal(partesDe(TAM_PARTE), 1)
  assert.equal(partesDe(TAM_PARTE + 1), 2)
  assert.equal(partesDe(6_528_507), 1) // la nota real de 33 min
  assert.equal(formatoDuracion(1996.736), '33:17')
  assert.equal(formatoDuracion(3725), '1:02:05')
  assert.equal(formatoDuracion(59.4), '0:59')
})

test('Levy recibe el texto completo con nombre y duración, y lo largo se parte sin perder nada', () => {
  const [uno] = adjuntosDeAudio({ nombre: 'Paseo de los Mirlos 5.m4a', segundos: 1996.7, texto: 'Hoy caminé y pensé en el plan.' })
  assert.equal(uno.name, 'Paseo de los Mirlos 5 · transcripción.txt')
  assert.match(uno.content, /^Nota de voz «Paseo de los Mirlos 5\.m4a» · duración 33:17/)
  assert.ok(uno.content.endsWith('Hoy caminé y pensé en el plan.'))
  // Viaja dentro del mensaje (el mismo sobre que el texto pegado) y se recupera igual.
  const msg = encodeTextAttachments('', [uno])
  assert.deepEqual(decodeTextAttachments(msg).files, [uno])

  const frase = 'Esta es una idea larga de la caminata que no se debe perder. '
  const largo = frase.repeat(4000) // ~244 000 caracteres: unas cuatro horas de voz
  const partes = adjuntosDeAudio({ nombre: 'largo.m4a', segundos: 4 * 3600, texto: largo })
  assert.equal(partes.length, 3)
  assert.match(partes[1].name, /\(2 de 3\)\.txt$/)
  for (const p of partes) assert.ok(p.content.length <= MAX_TEXT_CHARACTERS, `${p.name}: ${p.content.length}`)
  assert.equal(partirTexto(largo).join(' ').replace(/\s+/g, ' '), largo.trim().replace(/\s+/g, ' '))
})

test('lo que ve Daniel mientras tanto', () => {
  assert.equal(textoFase('nota.m4a', { fase: 'subiendo', progreso: 0.4 }), '«nota.m4a» · subiendo 40 %')
  assert.equal(textoFase('nota.m4a', { fase: 'transcribiendo', hechos: 1, trozos: 4 }), '«nota.m4a» · transcribiendo 2 de 4')
  assert.equal(textoFase('nota.m4a', { fase: 'transcribiendo', hechos: 0, trozos: 0 }), '«nota.m4a» · transcribiendo…')
})

test('ffmpeg: sin shell, mono 16 kHz, trozos de 10 min', () => {
  const a = argsTrozos('/ruta con espacios/Paseo de los Mirlos 5.m4a', '/tmp/t/trozo-%03d.mp3')
  assert.equal(a[a.indexOf('-i') + 1], '/ruta con espacios/Paseo de los Mirlos 5.m4a')
  assert.equal(a[a.indexOf('-ar') + 1], '16000')
  assert.equal(a[a.indexOf('-ac') + 1], '1')
  assert.equal(a[a.indexOf('-segment_time') + 1], '600')
  assert.equal(a.at(-1), '/tmp/t/trozo-%03d.mp3')
  assert.ok(a.includes('-nostdin'))
})

// ── Subida real por partes, con ffmpeg real y un motor de voz falso ──
const FFMPEG = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find(p => existsSync(p))
let dir = ''
before(() => { dir = mkdtempSync(join(tmpdir(), 'audio-adjunto-')) })
after(() => { if (dir) rmSync(dir, { recursive: true, force: true }) })

/** `fetch` falso que llama a la ruta como lo haría Next (mismas funciones del servidor, sin red). */
function transportePara(dirSubidas: string, transcribir: Transcriptor, cortes = new Set<number>()): typeof fetch {
  let llamadas = 0
  return (async (url: string | URL | Request, init?: RequestInit) => {
    llamadas++
    if (cortes.has(llamadas)) throw new TypeError('Load failed') // la red del teléfono parpadea
    const q = new URL(String(url), 'http://x').searchParams
    if (init?.method === 'POST') {
      const cuerpo = new Uint8Array(await (init.body as Blob).arrayBuffer())
      try {
        const e = await recibirParte({ id: q.get('id')!, parte: Number(q.get('parte')), total: Number(q.get('total')), bytes: Number(q.get('bytes')), nombre: q.get('nombre')!, tipo: q.get('tipo')! }, cuerpo, transcribir, dirSubidas)
        return Response.json(e)
      } catch (error) { return Response.json({ error: (error as Error).message }, { status: (error as { status?: number }).status ?? 500 }) }
    }
    const e = await leerEstado(q.get('id')!, dirSubidas)
    return e ? Response.json(e) : Response.json({ error: 'no existe' }, { status: 404 })
  }) as typeof fetch
}

test('un WAV de 21 min (5 partes) se arma, se parte en 3 trozos de voz y vuelve completo y en orden', { skip: !FFMPEG }, async () => {
  const wav = join(dir, 'Paseo largo.wav')
  // 21 min de tono mono 16 kHz PCM: ~40 MB → cinco partes de subida y tres trozos de 10 min.
  execFileSync(FFMPEG!, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=16000:duration=1260', '-ac', '1', '-c:a', 'pcm_s16le', wav])
  const bytes = readFileSync(wav)
  const file = Object.assign(new Blob([bytes], { type: 'audio/wav' }), { name: 'Paseo largo.wav' })
  assert.equal(partesDe(file.size), 5)
  const recibidos: { nombre: string; tipo: string; bytes: number }[] = []
  const transcribir: Transcriptor = async (audio, nombre) => { recibidos.push({ nombre, tipo: audio.type, bytes: audio.size }); return { text: `trozo ${recibidos.length}`, provider: 'groq' } }
  const fases: string[] = []
  const r = await subirYTranscribirAudio(file, {
    transport: transportePara(join(dir, 'subidas'), transcribir, new Set([2])), // la 2.ª parte pierde la red una vez
    esperar: () => new Promise(res => setTimeout(res, 20)),
    onFase: f => fases.push(f.fase === 'subiendo' ? `s${Math.round(f.progreso * 100)}` : `t${f.hechos}/${f.trozos}`),
  })
  assert.equal(recibidos.length, 3)
  for (const t of recibidos) { assert.equal(t.tipo, 'audio/mpeg'); assert.ok(t.bytes > 0 && t.bytes < 25 * 1024 * 1024) }
  assert.equal(r.texto, 'trozo 1\n\ntrozo 2\n\ntrozo 3')
  assert.equal(r.nombre, 'Paseo largo.wav')
  assert.equal(r.motor, 'groq')
  assert.ok(r.segundos && Math.abs(r.segundos - 1260) < 1, String(r.segundos))
  assert.ok(fases.includes('s100'))
  // El audio y sus trozos no se quedan en disco: solo el estado con el texto.
  const carpetas = readdirSync(join(dir, 'subidas'))
  assert.equal(carpetas.length, 1)
  assert.deepEqual(readdirSync(join(dir, 'subidas', carpetas[0])), ['estado.json'])
})

test('partes repetidas se confirman sin duplicarse; fuera de orden, formato ajeno o demasiado grande se rechazan', async () => {
  const d = join(dir, 'reglas'), nada: Transcriptor = async () => ({ text: '' })
  const base = { id: 'prueba-reglas-0001', total: 2, bytes: TAM_PARTE + 3, nombre: 'n.m4a', tipo: 'audio/mp4' }
  await recibirParte({ ...base, parte: 0 }, new Uint8Array(TAM_PARTE), nada, d)
  const rep = await recibirParte({ ...base, parte: 0 }, new Uint8Array(TAM_PARTE), nada, d)
  assert.equal(rep.estado, 'subiendo')
  await assert.rejects(recibirParte({ ...base, id: 'prueba-reglas-0002', parte: 1 }, new Uint8Array(3), nada, d), /no existe/)
  await assert.rejects(recibirParte({ ...base, nombre: 'virus.exe', tipo: '' , parte: 0, id: 'prueba-reglas-0003' }, new Uint8Array(3), nada, d), /no es un audio/)
  await assert.rejects(recibirParte({ ...base, bytes: MAX_BYTES_AUDIO + 1, total: partesDe(MAX_BYTES_AUDIO + 1), parte: 0, id: 'prueba-reglas-0004' }, new Uint8Array(3), nada, d), /400 MB/)
  await assert.rejects(recibirParte({ ...base, parte: 0, id: '../../etc' }, new Uint8Array(3), nada, d), /inválido/)
  assert.equal(await leerEstado('../../etc', d), null)
})

test('un audio ilegible termina en error claro, no en espera eterna', { skip: !FFMPEG }, async () => {
  const basura = Object.assign(new Blob([new Uint8Array(5000).fill(7)], { type: 'audio/mp4' }), { name: 'roto.m4a' })
  await assert.rejects(subirYTranscribirAudio(basura, {
    transport: transportePara(join(dir, 'rotos'), async () => ({ text: 'no debería llegar' })),
    esperar: () => new Promise(res => setTimeout(res, 20)),
  }), /No pude leer ese audio/)
})

test('si el proceso murió a media transcripción, la siguiente pregunta la retoma y termina', { skip: !FFMPEG }, async () => {
  const d = join(dir, 'retomar'), id = 'prueba-retomar-0001'
  const m4a = join(dir, 'corta.m4a')
  execFileSync(FFMPEG!, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=300:sample_rate=16000:duration=20', '-ac', '1', '-c:a', 'aac', '-b:a', '24k', m4a])
  const bytes = readFileSync(m4a)
  // Primer proceso: guarda la subida y su transcripción «muere» (el motor nunca responde).
  let colgado = false
  const nunca: Transcriptor = () => { colgado = true; return new Promise(() => {}) }
  await recibirParte({ id, parte: 0, total: 1, bytes: bytes.length, nombre: 'corta.m4a', tipo: 'audio/mp4' }, new Uint8Array(bytes), nunca, d)
  for (let i = 0; i < 200 && !colgado; i++) await new Promise(r => setTimeout(r, 25)) // ya no toca el disco: está «muerto»
  assert.ok(colgado)
  // Simula el reinicio: este proceso ya no la tiene activa.
  ;(globalThis as { __arbrainAudios?: { activos: Set<string>; fila: Promise<unknown> } }).__arbrainAudios = { activos: new Set(), fila: Promise.resolve() }
  assert.equal((await leerEstado(id, d))!.estado, 'transcribiendo')
  const bien: Transcriptor = async () => ({ text: 'texto retomado', provider: 'groq' })
  let e = await leerEstado(id, d, bien)
  for (let i = 0; i < 100 && e!.estado !== 'listo'; i++) { await new Promise(r => setTimeout(r, 50)); e = await leerEstado(id, d, bien) }
  assert.equal(e!.estado, 'listo', JSON.stringify(e))
  assert.equal(e!.texto, 'texto retomado')
})
