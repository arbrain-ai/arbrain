import { requireChatPrincipal, chatAccessResponse } from '@/lib/chat-access'
import { ChatAccessError } from '@/lib/chat-access-policy'
import { getClaudeclawUrl, CLAUDECLAW_TOKEN, upstreamError } from '@/lib/claudeclaw'
import { tr } from '@/shared/i18n'

/** Proveedores del selector de modelos (11 dic 2026, al estilo T3 Code): cada arnés con su cuenta, su estado real y
 *  sus modelos vivos. Vive en el daemon (`GET /proveedores`); una fuente caída llega desconectada, no como error. */
export async function GET() {
  try {
    const principal = await requireChatPrincipal()
    if (!principal.owner) throw new ChatAccessError(tr('Se requiere una conversación propia.'), 403)
  } catch (error) { return chatAccessResponse(error) }
  try {
    const upstream = await fetch(`${await getClaudeclawUrl()}/proveedores`, {
      headers: { Authorization: `Bearer ${CLAUDECLAW_TOKEN}` },
      // Cada fuente tiene su propio tope de 20 s en el daemon; aquí un margen encima.
      signal: AbortSignal.timeout(30_000),
    })
    if (!upstream.ok) return upstreamError(upstream, tr('los proveedores de modelos'))
    return Response.json(await upstream.json())
  } catch {
    return Response.json({ error: tr('No pude alcanzar el daemon (ClaudeClaw).'), code: 'DAEMON_UNREACHABLE' }, { status: 503 })
  }
}
