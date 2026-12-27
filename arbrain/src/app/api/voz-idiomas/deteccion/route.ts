import { alDaemon, soloAppCliente } from '@/lib/daemon-local'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const no = await soloAppCliente()
  if (no) return no
  // Cargar System.Speech y WinRT en un PowerShell nuevo tarda varios segundos en un Windows lento.
  return alDaemon('/voz-idiomas', { plazoMs: 70_000 })
}
