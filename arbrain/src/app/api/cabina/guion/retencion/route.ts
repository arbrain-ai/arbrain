import { planningOwner, planningError } from '@/lib/planning/server'
import { raices } from '@/lib/cabina/documento-server'
import { esIdVideo, retencion } from '@/lib/cabina/guion-servidor'
import { esEdicionCliente } from '@/lib/edicion'

// Retención sobre el guion (fase 4, 7 dic 2026): la curva completa de un video propio (YouTube Analytics,
// `youtube_analytics_sync.py --curva`), cacheada 10 min. Sin token o con error: { error: 'sin dato' }, nunca una curva inventada.

export const runtime = 'nodejs'
export const maxDuration = 120
const NO_CACHE = { 'Cache-Control': 'no-store' }

export async function GET(request: Request) {
  try {
    await planningOwner()
    const id = new URL(request.url).searchParams.get('video') ?? ''
    if (!esIdVideo(id)) return Response.json({ error: 'sin dato' }, { status: 400, headers: NO_CACHE })
    // La copia del alumno no trae el sync del autor ni su token.
    if (esEdicionCliente()) return Response.json({ error: 'sin dato' }, { headers: NO_CACHE })
    const r = await retencion(id, raices().repo)
    return Response.json(r ?? { error: 'sin dato' }, { headers: NO_CACHE })
  } catch (error) { return planningError(error) }
}
