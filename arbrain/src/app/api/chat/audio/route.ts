/**
 * Notas de voz adjuntas al chat (11 dic 2026; contrato en features/chat/lib/audio-adjunto.ts).
 *
 * POST ?id&parte&total&bytes&nombre&tipo  cuerpo: los bytes de esa parte (≤ 8 MB). Con la última arranca la transcripción.
 * GET  ?id                                 estado: subiendo · transcribiendo (hechos de trozos) · listo (texto) · error.
 *
 * Cada trozo se transcribe por el MISMO camino que el dictado (/api/chat/transcribe): el daemon (`/live/transcribe`,
 * Groq Whisper con la llave del servidor) y, si no responde, los proveedores de esta web. En la edición cliente, solo su
 * daemon (la llave vive en su llavero).
 */
import { getClaudeclawUrl, CLAUDECLAW_TOKEN, urlDaemonCliente } from '@/lib/claudeclaw'
import { requireChatPrincipal, chatAccessResponse } from '@/lib/chat-access'
import { speechProviders, transcribe } from '@/features/live/server/transcribe'
import { transcribirEnDaemonCliente } from '@/features/live/server/transcribe-cliente'
import { esEdicionCliente } from '@/lib/edicion'
import { tokenDaemon } from '@/lib/daemon-local'
import { idiomaActual, tr } from '@/shared/i18n'
import { ErrorSubida, leerEstado, recibirParte, type Transcriptor } from '@/features/chat/server/audio-adjunto'

export const maxDuration = 120

const sinCache = { 'Cache-Control': 'no-store' }

function transcriptor(idioma: 'es' | 'en'): Transcriptor {
  return async (audio, nombre, signal) => {
    if (esEdicionCliente()) {
      const r = await transcribirEnDaemonCliente(audio, nombre, signal, { url: urlDaemonCliente(), token: tokenDaemon() })
      const cuerpo = await r.json().catch(() => null) as { text?: unknown; provider?: string; error?: string } | null
      if (r.ok && typeof cuerpo?.text === 'string') return { text: cuerpo.text, provider: cuerpo.provider ?? null }
      throw new Error(cuerpo?.error || tr('No se pudo transcribir la grabación.'))
    }
    try {
      const relay = new FormData(); relay.set('audio', audio, nombre)
      const upstream = await fetch(`${await getClaudeclawUrl()}/live/transcribe`, { method: 'POST', headers: { Authorization: `Bearer ${CLAUDECLAW_TOKEN}` }, body: relay, signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]) })
      const cuerpo = await upstream.json().catch(() => null) as { text?: unknown; provider?: string; error?: string } | null
      if (upstream.ok && typeof cuerpo?.text === 'string') return { text: cuerpo.text, provider: cuerpo.provider ?? null }
      if ([400, 413, 415, 422].includes(upstream.status)) throw new Error(cuerpo?.error || tr('El servicio no pudo leer esta grabación.'))
    } catch (error) {
      if (signal.aborted) throw error
      if (error instanceof Error && !(error.name === 'TimeoutError' || error.name === 'AbortError' || error instanceof TypeError)) throw error
    }
    const r = await transcribe(audio, speechProviders(process.env), signal, fetch, idioma)
    return { text: r.text, provider: r.provider }
  }
}

export async function POST(request: Request) {
  try { await requireChatPrincipal() } catch (error) { return chatAccessResponse(error) }
  const q = new URL(request.url).searchParams
  try {
    const cuerpo = new Uint8Array(await request.arrayBuffer())
    const estado = await recibirParte({
      id: q.get('id') ?? '', parte: Number(q.get('parte')), total: Number(q.get('total')), bytes: Number(q.get('bytes')),
      nombre: q.get('nombre') ?? '', tipo: q.get('tipo') ?? '',
    }, cuerpo, transcriptor(idiomaActual()))
    return Response.json(estado, { headers: sinCache })
  } catch (error) {
    if (error instanceof ErrorSubida) return Response.json({ error: tr(error.message) }, { status: error.status, headers: sinCache })
    console.error('[chat/audio] parte', error)
    return Response.json({ error: tr('No se pudo guardar el audio.') }, { status: 500, headers: sinCache })
  }
}

export async function GET(request: Request) {
  try { await requireChatPrincipal() } catch (error) { return chatAccessResponse(error) }
  const estado = await leerEstado(new URL(request.url).searchParams.get('id') ?? '', undefined, transcriptor(idiomaActual()))
  if (!estado) return Response.json({ error: tr('La subida no existe o expiró.') }, { status: 404, headers: sinCache })
  return Response.json(estado, { headers: sinCache })
}
