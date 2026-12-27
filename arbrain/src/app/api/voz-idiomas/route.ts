import { NOCACHE, soloAppCliente } from '@/lib/daemon-local'
import { plataformaServidor } from '@/features/permisos/lib/disponibilidad'
import { LOCALES_VOZ, localeVoz, preseleccion } from '@/features/asistente-voz/lib/asistente'
import { guardarPreferenciaVoz, leerPreferenciaVoz } from '@/features/asistente-voz/lib/preferencia-servidor'
import { idiomaActual, tr } from '@/shared/i18n/tr'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const no = await soloAppCliente()
  if (no) return no
  return Response.json({
    preferencia: leerPreferenciaVoz(),
    predeterminada: preseleccion(null, idiomaActual()),
    plataforma: plataformaServidor(process.env, process.platform),
    locales: LOCALES_VOZ,
  }, { headers: NOCACHE })
}

export async function POST(request: Request) {
  const no = await soloAppCliente(request, true)
  if (no) return no
  const body = await request.json().catch(() => null) as { idiomas?: unknown; pendiente?: unknown } | null
  const permitidos = LOCALES_VOZ.map((l) => l.id).join(', ')
  if (!Array.isArray(body?.idiomas) || !body.idiomas.length) return Response.json({ error: tr('Elige al menos un idioma de voz: {permitidos}.', { permitidos }) }, { status: 400, headers: NOCACHE })
  const ajeno = body.idiomas.find((x) => !localeVoz(x))
  if (ajeno !== undefined) return Response.json({ error: tr('«{idioma}» no está en la lista de voces de Arbrain. Elige uno de estos: {permitidos}.', { idioma: String(ajeno).slice(0, 40), permitidos }), code: 'idioma_no_permitido' }, { status: 400, headers: NOCACHE })
  try {
    return Response.json({ preferencia: guardarPreferenciaVoz({ idiomas: body.idiomas, pendiente: body.pendiente === true }) }, { headers: NOCACHE })
  } catch {
    return Response.json({ error: tr('No pude guardar tus idiomas de voz. Cierra y vuelve a abrir Arbrain e inténtalo otra vez.') }, { status: 500, headers: NOCACHE })
  }
}
