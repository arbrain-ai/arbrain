// «Ver tu cerebro › Campos» (6 dic 2026): los campos del conocimiento y a cuáles se engancha cada memoria.
// Solo lectura del cerebro; escribe únicamente su caché de clasificación (features/cerebro/server/campos.ts).
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { hasRole } from '@/lib/auth-utils'
import { camposDelCerebro } from '@/features/cerebro/server/campos'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function authorized(): Promise<boolean> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  return hasRole(user.id, 'owner', 'admin')
}

export async function GET(request: Request) {
  if (!(await authorized())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const force = new URL(request.url).searchParams.get('refresh') === '1'
  return NextResponse.json(await camposDelCerebro(force), { headers: { 'Cache-Control': 'no-store' } })
}
