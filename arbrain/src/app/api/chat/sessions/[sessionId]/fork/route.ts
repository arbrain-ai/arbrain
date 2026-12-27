import { randomUUID } from 'node:crypto'
import { requireChatPrincipal, resolveChatConversation, chatAccessResponse } from '@/lib/chat-access'
import { createServiceClient } from '@/lib/supabase/service'
import { getClaudeclawUrl, CLAUDECLAW_TOKEN, upstreamError } from '@/lib/claudeclaw'
import { mensajeParaCopia, puntoParaMotor, motorRecuerda, patronTitulosParecidos, planDeCopia, tituloBifurcada, trozos, type FilaOrigen } from '@/features/chat/lib/conversacion-bifurcada'
import { tr } from '@/shared/i18n'

// POST /api/chat/sessions/[sessionId]/fork   body opcional: { forkId, hastaTurnId }
//
// Bifurcar (1 oct 2026): una conversación NUEVA con el historial de la original; la original no se toca. Con
// `hastaTurnId` («Crear conversación desde aquí», 22 dic 2026) llega hasta ese turno, incluida su respuesta. En los dos
// casos lleva una sola versión de cada mensaje editado (planDeCopia). Orden a propósito:
//   0. Se leen los mensajes y se decide qué lleva la copia, antes de crear nada.
//   1. El daemon crea la sesión NATIVA del motor (Claude forkSession / Codex thread/fork) y la liga al id de la
//      copia. Es lo que hace que Levy recuerde el contexto. Va primero: si el daemon no puede, no se crea una
//      copia solo de pantalla que aparente memoria que no tiene.
//   2. Se inserta la fila con esos mensajes. Si algo falla aquí se borra la fila (cascada) y el cliente
//      reintenta con el mismo `forkId`: el daemon lo reconoce y no crea otra sesión del motor.
// `forkId` lo manda el cliente para que un reintento (la respuesta se perdió) no deje dos copias.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PAGINA = 1000
const LOTE = 200
/** Tope de la espera al motor: el fork de Claude lanza un proceso hijo (hasta 60 s en el daemon). */
const ESPERA_DAEMON_MS = 75_000

interface RespuestaFork { engine?: 'claude' | 'codex' | 'antigravity' | 'none'; reused?: boolean; contexto?: 'nativo' | 'semilla' }

export async function POST(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params
  if (!UUID.test(sessionId)) return Response.json({ error: tr('Esta conversación no se puede bifurcar.') }, { status: 400 })

  let principal
  let scope
  try {
    principal = await requireChatPrincipal()
    scope = await resolveChatConversation(principal, sessionId)
  } catch (error) { return chatAccessResponse(error) }

  const body = await request.json().catch(() => ({})) as { forkId?: unknown; hastaTurnId?: unknown }
  const forkId = typeof body.forkId === 'string' && UUID.test(body.forkId) ? body.forkId.toLowerCase() : randomUUID()
  if (forkId === sessionId.toLowerCase()) return Response.json({ error: tr('La copia no puede tener el mismo id que la original.') }, { status: 400 })

  // Un punto mal formado nunca se convierte en «copiar todo».
  if (body.hastaTurnId !== undefined && (typeof body.hastaTurnId !== 'string' || !body.hastaTurnId.trim() || body.hastaTurnId.length > 200)) {
    return Response.json({ error: tr('El punto elegido no es válido.') }, { status: 400 })
  }
  const hastaTurnId = typeof body.hastaTurnId === 'string' ? body.hastaTurnId.trim() : null

  const service = createServiceClient()
  const { data: origen, error: errorOrigen } = await service.from('chat_sessions').select('*').eq('id', sessionId).maybeSingle()
  if (errorOrigen) return Response.json({ error: errorOrigen.message }, { status: 500 })
  if (!origen) return Response.json({ error: tr('Conversación no encontrada.') }, { status: 404 })

  // Mismo orden que lee el chat: por fecha y, en empate, el usuario antes que Levy. Así el trigger de la base
  // deja `last_role` en el último mensaje real y el semáforo de la copia no se desordena.
  const mensajes: FilaOrigen[] = []
  for (;;) {
    const { data: pagina, error } = await service
      .from('chat_messages')
      .select('id, role, content, created_at, audio_url, image_url, metadata')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: true })
      .order('role', { ascending: false })
      .order('id', { ascending: true })
      .range(mensajes.length, mensajes.length + PAGINA - 1)
    if (error) return Response.json({ error: error.message }, { status: 500 })
    if (!pagina?.length) break
    mensajes.push(...pagina as FilaOrigen[])
  }
  if (!mensajes.length) return Response.json({ error: tr('Esta conversación aún no tiene mensajes que bifurcar.') }, { status: 400 })
  const plan = planDeCopia(mensajes, hastaTurnId)
  if (!plan.ok) {
    const [status, error] = plan.motivo === 'no_encontrado' ? [404, tr('Ese mensaje no está en esta conversación.')] as const
      : plan.motivo === 'sin_respuesta' ? [409, tr('La respuesta de ese mensaje aún no está guardada. Espera a que termine e intenta de nuevo.')] as const
        : [409, tr('No se pudo reconstruir la versión elegida. No se creó nada.')] as const
    return Response.json({ error }, { status })
  }

  // Un reintento reutiliza la copia que ya quedó; si no, calcula el título sin chocar con otras bifurcaciones.
  const { data: yaExiste } = await service.from('chat_sessions').select('*').eq('id', forkId).maybeSingle()
  if (yaExiste) {
    try { await resolveChatConversation(principal, forkId, scope.account) } catch (error) { return chatAccessResponse(error) }
  }
  let titulo = yaExiste?.title as string | undefined
  if (!titulo) {
    const { data: parecidos } = await service.from('chat_sessions').select('title').ilike('title', patronTitulosParecidos(origen.title as string)).limit(200)
    titulo = tituloBifurcada(origen.title as string, (parecidos ?? []).map((f) => String(f.title)))
  }

  // 1) Motor.
  let motor: RespuestaFork
  try {
    const upstream = await fetch(`${await getClaudeclawUrl()}/chat/fork`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${CLAUDECLAW_TOKEN}` },
      body: JSON.stringify({ ownerId: scope.owner, account: scope.account, sourceId: sessionId, forkId, title: titulo,
        ...puntoParaMotor(plan, scope.account) }),
      signal: AbortSignal.timeout(ESPERA_DAEMON_MS),
    })
    if (!upstream.ok) return upstreamError(upstream, tr('bifurcar la conversación'))
    motor = await upstream.json() as RespuestaFork
  } catch (error) {
    const agotado = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    return Response.json({
      error: agotado
        ? tr('El motor tardó demasiado en bifurcar la conversación. No se creó nada; intenta de nuevo.')
        : tr('No se pudo hablar con el servidor del chat. No se creó la copia; intenta de nuevo en un momento.'),
    }, { status: agotado ? 504 : 503 })
  }
  const contextoMotor = motorRecuerda(motor)

  if (yaExiste) return Response.json({ session: yaExiste, engine: motor.engine ?? 'none', contextoMotor, contexto: motor.contexto, reused: true })

  // 2) Fila + mensajes.
  const { error: errorFila } = await service.from('chat_sessions').insert({
    id: forkId,
    title: titulo,
    profile_id: scope.owner,
    account: origen.account ?? null,
    is_favorite: false,
  })
  if (errorFila) return Response.json({ error: errorFila.message }, { status: 500 })

  try {
    for (const lote of trozos(plan.filas, LOTE)) {
      const { error: errorInsert } = await service.from('chat_messages').insert(lote.map((m) => mensajeParaCopia(m, forkId)))
      if (errorInsert) throw new Error(errorInsert.message)
    }
  } catch (error) {
    await service.from('chat_sessions').delete().eq('id', forkId) // cascada: no queda copia a medias
    return Response.json({ error: tr('No se pudieron copiar los mensajes: {detalle}', { detalle: error instanceof Error ? error.message : tr('error desconocido') }) }, { status: 500 })
  }

  // La copia nace «de hoy» (sube a Recientes) y ya vista (gris): quien la crea está mirándola.
  const ahora = new Date().toISOString()
  const { data: copia, error: errorFinal } = await service
    .from('chat_sessions')
    .update({ last_message_at: ahora, updated_at: ahora, last_read_at: ahora })
    .eq('id', forkId)
    .select('*')
    .single()
  if (errorFinal || !copia) {
    await service.from('chat_sessions').delete().eq('id', forkId)
    return Response.json({ error: errorFinal?.message ?? tr('No se pudo terminar la copia.') }, { status: 500 })
  }
  return Response.json({ session: copia, engine: motor.engine ?? 'none', contextoMotor, contexto: motor.contexto, reused: false })
}
