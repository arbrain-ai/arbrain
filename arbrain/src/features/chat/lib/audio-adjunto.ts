/**
 * NOTAS DE VOZ ADJUNTAS AL CHAT (11 dic 2026, Daniel: «Es probable que este hábito lo haga más seguido y en ese sentido
 * podértelo subir desde el teléfono. Me parece que ahora mismo no puedo»).
 *
 * El «+» del chat acepta un archivo de audio (la grabadora del iPhone da `.m4a`; también mp3, wav, webm, ogg…). El
 * navegador lo sube en partes de 8 MB a `/api/chat/audio` (el proxy de Next corta cuerpos de más de 25 MB y en el
 * teléfono una parte que falla se reintenta sola), el servidor lo parte en trozos de 10 min con ffmpeg y transcribe
 * cada trozo por el MISMO camino del dictado (daemon → Groq Whisper, español). El texto vuelve como adjunto de texto
 * del mensaje (text-attachments.ts): Levy lo recibe completo, con nombre del archivo y duración, y Daniel lo ve como
 * tarjeta en la caja antes de enviar.
 *
 * Sin dependencias del navegador: se prueba en Node con un `fetch` falso.
 */
import { tr } from '@/shared/i18n'
import { MAX_TEXT_CHARACTERS, type TextAttachment } from './text-attachments'

/** Extensiones que se aceptan. La grabadora del iPhone graba `.m4a` (AAC); WhatsApp manda `.ogg`/`.opus`. */
export const EXTENSIONES_AUDIO = ['m4a', 'mp3', 'wav', 'webm', 'ogg', 'oga', 'opus', 'aac', 'flac', 'caf', 'amr'] as const

/** Para el `accept` del selector. `audio/*` es lo que hace que iOS ofrezca Archivos con las notas de voz. */
export const ACCEPT_AUDIO = ['audio/*', ...EXTENSIONES_AUDIO.map(e => `.${e}`)].join(',')

/** Tamaño de cada parte de la subida (debajo del tope de 25 MB del proxy, con aire para reintentar en datos móviles). */
export const TAM_PARTE = 8 * 1024 * 1024
/** Lo más que se acepta: ~4 h a la calidad de la grabadora del iPhone sobra; un WAV largo cabe hasta 400 MB. */
export const MAX_BYTES_AUDIO = 400 * 1024 * 1024
/** Duración máxima: 4 h (24 trozos de 10 min). */
export const MAX_SEGUNDOS_AUDIO = 4 * 3600
/** Cada trozo que va al motor de transcripción: 10 min de voz mono a 16 kHz, ~2.4 MB en MP3 (Groq acepta 25 MB). */
export const SEGUNDOS_TROZO = 600

export function extensionDeAudio(nombre: string): string {
  const m = nombre.split(/[?#]/)[0].match(/\.([A-Za-z0-9]{1,5})$/)
  return m ? m[1].toLowerCase() : ''
}

/** ¿Es un audio que aceptamos? Por tipo o por extensión: Safari deja `type` vacío o raro (`audio/x-m4a`) a veces. */
export function esArchivoDeAudio(file: { name: string; type?: string }): boolean {
  const tipo = (file.type ?? '').toLowerCase()
  return tipo.startsWith('audio/') || (EXTENSIONES_AUDIO as readonly string[]).includes(extensionDeAudio(file.name))
}

/** Cuántas partes lleva la subida de un archivo de `bytes`. */
export function partesDe(bytes: number): number {
  return Math.max(1, Math.ceil(bytes / TAM_PARTE))
}

/** Identificador de una subida. `crypto.randomUUID` no existe fuera de HTTPS (el teléfono por IP de la tailnet). */
export function idSubida(): string {
  try { if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID() } catch { /* sin contexto seguro */ }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`
}
export const ID_SUBIDA_VALIDO = /^[a-z0-9-]{12,64}$/

/** 1996.7 → «33:17»; 3725 → «1:02:05». */
export function formatoDuracion(segundos: number): string {
  const s = Math.max(0, Math.round(segundos))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
  const dos = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${dos(m)}:${dos(r)}` : `${m}:${dos(r)}`
}

/** Parte un texto largo en pedazos de hasta `max` caracteres, cortando en un fin de frase o un espacio. */
export function partirTexto(texto: string, max = MAX_TEXT_CHARACTERS - 2000): string[] {
  const partes: string[] = []
  let resto = texto.trim()
  while (resto.length > max) {
    const ventana = resto.slice(0, max)
    let corte = Math.max(ventana.lastIndexOf('\n'), ventana.lastIndexOf('. '), ventana.lastIndexOf('? '), ventana.lastIndexOf('! '))
    if (corte < max * 0.5) corte = ventana.lastIndexOf(' ')
    if (corte < max * 0.5) corte = max - 1
    partes.push(resto.slice(0, corte + 1).trim())
    resto = resto.slice(corte + 1).trim()
  }
  if (resto) partes.push(resto)
  return partes
}

/** Lo que el servidor devuelve de una subida (GET /api/chat/audio?id=…). */
export interface EstadoAudio {
  estado: 'subiendo' | 'transcribiendo' | 'listo' | 'error'
  nombre: string
  bytes: number
  segundos?: number | null
  trozos?: number
  hechos?: number
  texto?: string
  motor?: string | null
  error?: string
}

/** Resultado de una nota de voz transcrita. */
export interface AudioTranscrito { nombre: string; segundos: number | null; texto: string; motor?: string | null }

/**
 * Los adjuntos de texto que viajan en el mensaje. El primero abre con nombre y duración: Levy sabe qué escucha.
 * Un audio de horas puede pasar del tope de 100 000 caracteres por adjunto: se parte en «(1 de 2)», «(2 de 2)».
 */
export function adjuntosDeAudio(a: AudioTranscrito): TextAttachment[] {
  const base = a.nombre.replace(/\.[A-Za-z0-9]{1,5}$/, '') || tr('Nota de voz')
  const duracion = a.segundos != null && Number.isFinite(a.segundos) ? formatoDuracion(a.segundos) : null
  const cabecera = duracion
    ? tr('Nota de voz «{nombre}» · duración {duracion} · transcrita automáticamente', { nombre: a.nombre, duracion })
    : tr('Nota de voz «{nombre}» · transcrita automáticamente', { nombre: a.nombre })
  const texto = a.texto.trim() || tr('[El audio no tenía voz que transcribir]')
  const partes = partirTexto(texto)
  return partes.map((parte, i) => ({
    name: partes.length > 1
      ? tr('{base} · transcripción ({n} de {total}).txt', { base, n: i + 1, total: partes.length })
      : tr('{base} · transcripción.txt', { base }),
    content: i === 0 ? `${cabecera}\n\n${parte}` : parte,
  }))
}

/** Lo que ve Daniel mientras tanto, junto a la caja del chat. */
export type FaseAudio = { fase: 'subiendo'; progreso: number } | { fase: 'transcribiendo'; hechos: number; trozos: number }

export function textoFase(nombre: string, f: FaseAudio): string {
  if (f.fase === 'subiendo') return tr('«{nombre}» · subiendo {pct} %', { nombre, pct: Math.round(f.progreso * 100) })
  if (f.trozos > 1) return tr('«{nombre}» · transcribiendo {n} de {total}', { nombre, n: Math.min(f.hechos + 1, f.trozos), total: f.trozos })
  return tr('«{nombre}» · transcribiendo…', { nombre })
}

export class FalloAudio extends Error {
  constructor(mensaje: string) { super(mensaje); this.name = 'FalloAudio' }
}

interface OpcionesSubida {
  transport?: typeof fetch
  onFase?: (f: FaseAudio) => void
  esperar?: (ms: number) => Promise<void>
  id?: string
  /** Cuánto se espera la transcripción, como mucho. */
  maxEsperaMs?: number
  ruta?: string
}

const dormir = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

async function leerError(r: Response): Promise<string> {
  const cuerpo = await r.json().catch(() => null) as { error?: string } | null
  return cuerpo?.error || tr('El servidor respondió {estado}.', { estado: r.status })
}

/**
 * Sube el audio en partes y espera su transcripción. Cada parte se reintenta (la red del teléfono parpadea); la espera
 * pregunta por el estado cada 1.5 s y aguanta cortes de red (la pantalla bloqueada congela la página: al volver sigue).
 */
export async function subirYTranscribirAudio(file: Blob & { name: string }, o: OpcionesSubida = {}): Promise<AudioTranscrito> {
  const transport = o.transport ?? fetch, esperar = o.esperar ?? dormir, ruta = o.ruta ?? '/api/chat/audio'
  if (!esArchivoDeAudio(file)) throw new FalloAudio(tr('«{nombre}» no es un audio que pueda transcribir (m4a, mp3, wav, webm, ogg).', { nombre: file.name }))
  if (!file.size) throw new FalloAudio(tr('«{nombre}» está vacío.', { nombre: file.name }))
  if (file.size > MAX_BYTES_AUDIO) throw new FalloAudio(tr('«{nombre}» pesa más de 400 MB. Pártelo o expórtalo con menos calidad.', { nombre: file.name }))
  const id = o.id ?? idSubida(), total = partesDe(file.size)
  const base = `${ruta}?id=${encodeURIComponent(id)}`
  o.onFase?.({ fase: 'subiendo', progreso: 0 })
  for (let parte = 0; parte < total; parte++) {
    const trozo = file.slice(parte * TAM_PARTE, Math.min(file.size, (parte + 1) * TAM_PARTE))
    const url = `${base}&parte=${parte}&total=${total}&bytes=${file.size}&nombre=${encodeURIComponent(file.name)}&tipo=${encodeURIComponent(file.type || '')}`
    for (let intento = 0; ; intento++) {
      let r: Response | null = null
      try { r = await transport(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: trozo }) } catch { r = null }
      if (r?.ok) { await r.body?.cancel().catch(() => {}); break }
      if (r && r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) throw new FalloAudio(await leerError(r))
      if (r) await r.body?.cancel().catch(() => {})
      if (intento >= 3) throw new FalloAudio(r ? await leerError(r) : tr('Se cortó la conexión al subir el audio. Vuelve a adjuntarlo.'))
      await esperar(1000 * (intento + 1))
    }
    o.onFase?.({ fase: 'subiendo', progreso: (parte + 1) / total })
  }
  const limite = Date.now() + (o.maxEsperaMs ?? 30 * 60_000)
  let fallosSeguidos = 0
  o.onFase?.({ fase: 'transcribiendo', hechos: 0, trozos: 0 })
  while (Date.now() < limite) {
    await esperar(1500)
    let r: Response | null = null
    try { r = await transport(base, { method: 'GET', cache: 'no-store' }) } catch { r = null }
    if (!r || !r.ok) {
      if (r && r.status === 404) throw new FalloAudio(tr('El servidor perdió el audio (¿se reinició?). Vuelve a adjuntarlo.'))
      if (r) await r.body?.cancel().catch(() => {})
      if (++fallosSeguidos > 40) throw new FalloAudio(tr('No hay conexión con Arbrain para saber cómo va la transcripción.'))
      continue
    }
    fallosSeguidos = 0
    const e = await r.json() as EstadoAudio
    if (e.estado === 'listo') return { nombre: e.nombre || file.name, segundos: e.segundos ?? null, texto: e.texto ?? '', motor: e.motor ?? null }
    if (e.estado === 'error') throw new FalloAudio(e.error || tr('No se pudo transcribir el audio.'))
    o.onFase?.({ fase: 'transcribiendo', hechos: e.hechos ?? 0, trozos: e.trozos ?? 0 })
  }
  throw new FalloAudio(tr('La transcripción tardó demasiado. Vuelve a intentarlo.'))
}
