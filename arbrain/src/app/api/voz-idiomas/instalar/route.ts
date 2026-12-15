import { alDaemon, soloAppCliente } from '@/lib/daemon-local'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const no = await soloAppCliente()
  if (no) return no
  return alDaemon('/voz-idiomas/instalar')
}

export async function POST(request: Request) {
  const no = await soloAppCliente(request, true)
  if (no) return no
  const body = await request.json().catch(() => ({})) as { idiomas?: unknown }
  return alDaemon('/voz-idiomas/instalar', { method: 'POST', body: JSON.stringify({ idiomas: body.idiomas }), confirmar: true, plazoMs: 70_000 })
}
