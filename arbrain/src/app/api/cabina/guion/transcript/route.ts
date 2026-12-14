import { planningOwner, planningError } from '@/lib/planning/server'
import { raices } from '@/lib/cabina/documento-server'
import { esIdVideo, transcriptPropio } from '@/lib/cabina/guion-servidor'

// Transcript de un video del canal (fase 4, 7 dic 2026): segmentos { inicio, fin, texto } del corpus del repo
// (CARPETAS_TRANSCRIPT en guion-servidor.ts). Si no hay: { error: 'sin dato' }.

export const runtime = 'nodejs'
const NO_CACHE = { 'Cache-Control': 'no-store' }

export async function GET(request: Request) {
  try {
    await planningOwner()
    const id = new URL(request.url).searchParams.get('video') ?? ''
    if (!esIdVideo(id)) return Response.json({ error: 'sin dato' }, { status: 400, headers: NO_CACHE })
    const t = await transcriptPropio(id, raices().repo)
    return Response.json(t ? { video: id, fuente: t.fuente, segmentos: t.segmentos } : { error: 'sin dato' }, { headers: NO_CACHE })
  } catch (error) { return planningError(error) }
}
