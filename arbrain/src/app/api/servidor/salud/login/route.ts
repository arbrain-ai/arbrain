import { alDaemon } from '@/lib/daemon-local'
import { accesoSaludServidor } from '@/lib/salud-servidor-acceso'

// «Volver a entrar a Claude»: el daemon lanza el login OFICIAL del CLI y el navegador se abre en esa máquina.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const no = await accesoSaludServidor(request, true)
  if (no) return no
  return alDaemon('/salud/claude/login', { method: 'POST', body: '{}', plazoMs: 20_000 })
}
