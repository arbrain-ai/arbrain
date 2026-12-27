/**
 * Voz de la edición cliente (21 oct 2026, carril VOZ; Daniel: «puedes pintar una interfaz de usuario para que el
 * usuario utilice la llave de Groq»).
 *
 * El alumno pega su llave gratuita de Groq en Ajustes › Voz; la app la guarda en el llavero del sistema y se la entrega
 * al daemon por stdin, como las demás (cofre.ts). Aquí se decide con qué se transcribe y se prueba la llave.
 *   - Edición cliente: SOLO la llave del cofre. Nunca el `.env` del cerebro (lo puede escribir un agente) ni el entorno.
 *   - Instalación de Daniel: lo de siempre, Groq y LemonFox desde su `.env`.
 */
import { speechProviders, type SpeechProvider } from '../live/transcribe.js'
import { llaveVoz } from './cofre.js'
import { a16k, leerWav, marcasLemonfox, transcribirConTiempos, wav, type Marca } from './marcas-groq.js'
import { idiomaInstalacion, type Idioma } from '../idioma.js'
import { idiomasVozGuardados } from './voz-idiomas.js'
import { tr } from '../i18n/tr.js'

export function proveedoresVoz(cliente: boolean, envArchivo: () => Record<string, string | undefined>, llave: string | undefined = llaveVoz()): SpeechProvider[] {
  if (cliente) return speechProviders({ GROQ_API_KEY: llave })
  return speechProviders(envArchivo())
}

export interface PruebaVoz { ok: boolean; ms?: number; code?: string; error?: string }

const MODELOS = 'https://api.groq.com/openai/v1/models'

/**
 * «Probar» de Ajustes › Voz: lista los modelos de Groq con la llave (gratis, no gasta cuota de audio). Nunca devuelve
 * la llave ni el cuerpo crudo del proveedor.
 */
export async function probarLlaveVoz(llave: string | undefined, transport: typeof fetch = fetch): Promise<PruebaVoz> {
  if (!llave?.trim()) return { ok: false, code: 'falta_llave', error: tr('Tu Arbrain todavía no ve la llave de Groq.') }
  const t0 = Date.now()
  try {
    const r = await transport(MODELOS, { headers: { Authorization: `Bearer ${llave.trim()}` }, signal: AbortSignal.timeout(10_000) })
    await r.body?.cancel().catch(() => {})
    if (r.ok) return { ok: true, ms: Date.now() - t0 }
    if (r.status === 401 || r.status === 403) return { ok: false, code: 'llave_invalida', error: tr('Groq no reconoce esa llave.') }
    if (r.status === 429) return { ok: false, code: 'saturado', error: tr('Groq está ocupado. Tu llave está bien; prueba en un minuto.') }
    return { ok: false, code: 'error', error: tr('Groq respondió {estado}.', { estado: r.status }) }
  } catch (e) {
    const nombre = (e as Error)?.name
    return nombre === 'TimeoutError' || nombre === 'AbortError'
      ? { ok: false, code: 'tiempo', error: tr('Groq tardó demasiado en responder.') }
      : { ok: false, code: 'sin_red', error: tr('No hay conexión con Groq.') }
  }
}

/**
 * Leer las respuestas en voz alta en la edición cliente (v0.2.10; grupal del 23 oct: «la voz por defecto en Windows es
 * fea»). Con la llave de LemonFox del alumno, `/tts` devuelve el audio de LemonFox ya a la velocidad del lector (`speed`
 * de LemonFox; el lector suena a 1x de su propio buffer, ver voz-servidor.ts) y, desde el 29 oct, con las marcas
 * exactas de cada palabra si el alumno tiene su llave de Groq (marcas-groq.ts). Sin llave de LemonFox, `null`: la web
 * cae a la mejor voz del sistema (chat-speech.ts › currentVoice). Nunca devuelve la llave ni el cuerpo crudo del proveedor.
 */
export const VOZ_LEMONFOX = 'alex'
/** Las voces en español de LemonFox (lemonfox.ai/apis/text-to-speech, «Spanish»). La app elige una en Ajustes › Voz;
 *  lo que no esté aquí cae a la de siempre. `noel` venía en la propuesta y salió (18 nov 2026): no se pudo confirmar que
 *  exista, y una voz que no existe haría fallar «Probar» y la lectura. */
export const VOCES_LEMONFOX = ['alex', 'dora'] as const
export function vozLemonfoxElegida(v: unknown): string {
  return typeof v === 'string' && (VOCES_LEMONFOX as readonly string[]).includes(v) ? v : VOZ_LEMONFOX
}
/**
 * Ajustes › Idioma en English (13 nov 2026): una voz masculina de inglés de EE. UU. de LemonFox (Levy es él), con el
 * mismo motor. `language` de LemonFox: 'es' o 'en-us'. En español respeta la voz elegida en Ajustes › Voz.
 */
export const VOZ_LEMONFOX_EN = 'fenrir'
export function vozLemonfox(idioma: Idioma, voz?: unknown): { voice: string; language: string } {
  return idioma === 'en' ? { voice: VOZ_LEMONFOX_EN, language: 'en-us' } : { voice: vozLemonfoxElegida(voz), language: 'es' }
}
const SPEECH = 'https://api.lemonfox.ai/v1/audio/speech'

export function idiomaDeLaVoz(idiomas: readonly string[] = idiomasVozGuardados(), app: Idioma = idiomaInstalacion()): Idioma {
  const lengua = idiomas[0]?.slice(0, 2)
  return lengua === 'en' || lengua === 'es' ? lengua : app
}

/**
 * `marcas`: la tabla de `X-Marcas` (marcas-groq.ts) o `null`. `sinMarcas` dice por qué no vino, para `X-Marcas-Falta`:
 * `sin_llave_groq` es lo único que la web le cuenta al alumno (una vez: con su llave gratis de Groq el resaltado sigue
 * la voz exacto); lo demás (Groq ocupado, sin red) solo deja al lector con su respaldo, que es lo de antes.
 */
export type HablaLemonfox =
  | { ok: true; audio: Buffer; tempo: number; tipo: 'audio/mpeg' | 'audio/wav'; marcas: Marca[] | null; sinMarcas?: string }
  | { ok: false; status: number; error: string }

/**
 * `opciones.marcas`: lo pide el lector del chat. Con la llave de Groq del alumno, LemonFox entrega WAV (la muestra N
 * del archivo es la N que suena; el MP3 mete un relleno de arranque que cada decodificador recorta a su manera) y Groq
 * dice dónde cae cada palabra. Sin llave de Groq, o si no lo pide el lector, el MP3 de siempre.
 */
export async function hablarLemonfox(texto: string, tempo: number | undefined, llave: string | undefined, transport: typeof fetch = fetch, opciones: { marcas?: boolean; llaveGroq?: string; idioma?: Idioma; voz?: string } = {}): Promise<HablaLemonfox | null> {
  if (!llave?.trim()) return null
  const velocidad = typeof tempo === 'number' && Number.isFinite(tempo) ? Math.min(3, Math.max(0.5, tempo)) : 1
  const conMarcas = !!opciones.marcas && !!opciones.llaveGroq?.trim()
  const idioma = opciones.idioma ?? idiomaDeLaVoz()
  try {
    const r = await transport(SPEECH, {
      method: 'POST',
      headers: { Authorization: `Bearer ${llave.trim()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: texto, ...vozLemonfox(idioma, opciones.voz), speed: velocidad, response_format: conMarcas ? 'wav' : 'mp3' }),
      signal: AbortSignal.timeout(45_000),
    })
    if (!r.ok) {
      await r.body?.cancel().catch(() => {})
      const error = r.status === 401 || r.status === 403 ? tr('LemonFox no reconoce tu llave.') : r.status === 402 ? tr('Tu cuenta de LemonFox no tiene saldo.') : r.status === 429 ? tr('LemonFox está ocupado.') : tr('LemonFox respondió {estado}.', { estado: r.status })
      return { ok: false, status: r.status === 429 ? 429 : 502, error }
    }
    const audio = Buffer.from(await r.arrayBuffer())
    if (!conMarcas) return { ok: true, audio, tempo: velocidad, tipo: 'audio/mpeg', marcas: null, ...(opciones.marcas ? { sinMarcas: 'sin_llave_groq' } : {}) }
    const pcm = leerWav(audio)
    if (!pcm) return { ok: true, audio, tempo: velocidad, tipo: audio.toString('ascii', 0, 4) === 'RIFF' ? 'audio/wav' : 'audio/mpeg', marcas: null, sinMarcas: 'audio_no_wav' }
    const limpio = wav(pcm.s16, pcm.sr)
    const g = await transcribirConTiempos(wav(a16k(pcm.pcm, pcm.sr), 16_000), opciones.llaveGroq!, transport, undefined, idioma)
    if ('error' in g) return { ok: true, audio: limpio, tempo: velocidad, tipo: 'audio/wav', marcas: null, sinMarcas: g.error }
    const marcas = marcasLemonfox(texto, g.palabras, pcm.pcm, pcm.sr)
    return { ok: true, audio: limpio, tempo: velocidad, tipo: 'audio/wav', marcas, ...(marcas ? {} : { sinMarcas: 'groq_no_reconocio' }) }
  } catch (e) {
    const nombre = (e as Error)?.name
    return { ok: false, status: 503, error: nombre === 'TimeoutError' || nombre === 'AbortError' ? tr('LemonFox tardó demasiado.') : tr('No hay conexión con LemonFox.') }
  }
}
