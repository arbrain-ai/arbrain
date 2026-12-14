import { isDesktopAuthBypassFromHeaders } from '@/lib/desktop-auth-server'
import { createClient } from '@/lib/supabase/server'
import { getUserRole } from '@/lib/auth-utils'
import { checkMutationOrigin } from '@/lib/planning/server'
import { NOCACHE } from '@/lib/daemon-local'
import { tr } from '@/shared/i18n'

/**
 * Salud del servidor (23 nov 2026): la ve la app de escritorio o el dueño con sesión. El token del daemon vive en el
 * entorno de Next; el navegador nunca lo ve. Devuelve una respuesta de error o null si pasa.
 */
export async function accesoSaludServidor(request: Request, mutacion = false): Promise<Response | null> {
  if (mutacion) {
    try { checkMutationOrigin(request) } catch { return Response.json({ error: tr('Origen no autorizado.') }, { status: 403, headers: NOCACHE }) }
  }
  if (await isDesktopAuthBypassFromHeaders()) return null
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    const rol = user ? await getUserRole(user.id) : null
    if (rol === 'owner' || rol === 'admin') return null
  } catch { /* sin sesión */ }
  return Response.json({ error: tr('No autorizado.') }, { status: 401, headers: NOCACHE })
}
