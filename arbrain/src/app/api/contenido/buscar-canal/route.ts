import { planningOwner, planningError } from '@/lib/planning/server'
import { buscarCanales, ErrorBuscador, textoBusqueda } from '@/features/contenido/servidor'

// Buscador de canales (24 nov 2026, Daniel: «me encantaría un buscador para poder buscar cualquier canal desde esta
// interfaz… ahora que tengo YouTube bloqueado»). Cualquier canal de YouTube, no solo su universo: por nombre (100 u de
// cuota), por @handle o por enlace (1 u). La llave y la cuota viven en `cu_buscar.py`; aquí no hay llaves.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const H = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request) {
  try {
    await planningOwner()
    const q = textoBusqueda(new URL(request.url).searchParams.get('q'))
    if (!q) return Response.json({ error: 'Escribe al menos dos letras del canal.' }, { status: 400, headers: H })
    return Response.json(await buscarCanales(q), { headers: H })
  } catch (error) {
    if (error instanceof ErrorBuscador) return Response.json({ error: error.message }, { status: error.estado, headers: H })
    return planningError(error)
  }
}
