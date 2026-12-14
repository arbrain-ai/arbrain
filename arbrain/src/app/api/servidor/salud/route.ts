import { alDaemon } from '@/lib/daemon-local'
import { accesoSaludServidor } from '@/lib/salud-servidor-acceso'

// Salud del servidor por causa raíz (server/src/salud, 23 nov 2026): qué pasó y quién lo arregla, en las dos ediciones.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const no = await accesoSaludServidor(request)
  if (no) return no
  const fresco = new URL(request.url).searchParams.get('fresco') === '1'
  return alDaemon(`/salud/resumen${fresco ? '?fresco=1' : ''}`, { plazoMs: 45_000 })
}
