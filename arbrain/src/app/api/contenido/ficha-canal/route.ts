import { planningOwner, planningError } from '@/lib/planning/server'
import { canalValido, ErrorBuscador, fichaEnVivo, leerFichaCanal } from '@/features/contenido/servidor'

// «Ir al canal» dentro de Arbrain (youtube.com está bloqueado en horas de foco): sus últimos largos y sus mejores
// outliers del año, desde cuartel.db en solo lectura. ESQUEMA §8.4.
// 24 nov 2026 (buscador): un canal que no está en su universo se trae EN VIVO de YouTube (`cu_buscar.py`, 3 u de cuota,
// 3 h de caché) con la misma forma y `fuente: 'vivo'`; `?vivo=1` lo pide en vivo aunque esté en la base.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const H = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request) {
  try {
    await planningOwner()
    const q = new URL(request.url).searchParams
    const id = q.get('id') ?? q.get('c')
    if (!canalValido(id)) return Response.json({ error: 'Canal inválido.' }, { status: 400, headers: H })
    const f = q.get('vivo') === '1' ? null : await leerFichaCanal(id)
    return Response.json(f ?? await fichaEnVivo(id), { headers: H })
  } catch (error) {
    if (error instanceof ErrorBuscador) return Response.json({ error: error.message }, { status: error.estado, headers: H })
    return planningError(error)
  }
}
