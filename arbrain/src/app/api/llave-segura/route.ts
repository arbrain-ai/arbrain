import { aLaBandeja } from '@/features/decisiones/server'
import { NOMBRE_LLAVE, problemaDelValor } from '@/features/chat/lib/tarjeta-llave'
import { tr } from '@/shared/i18n'

// Llave segura (24 nov 2026, server/src/cabina/llave-segura.ts): la tarjeta de `pedir_llave` manda el valor aquí y esta
// ruta lo pasa a su servidor local con el secreto de la persona (el mismo que decide en la bandeja). Las dos ediciones.
// El valor no se registra, no se guarda en Supabase ni vuelve en la respuesta: solo viaja al daemon, que lo escribe en el .env.
// POST { accion: 'guardar', conversacion, nombre, valor } · { accion: 'cancelar', conversacion, nombre }.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const cuerpo = await request.json().catch(() => ({})) as Record<string, unknown>
  const { accion, conversacion, nombre, valor } = cuerpo
  if (typeof conversacion !== 'string' || !conversacion || conversacion.length > 200 || typeof nombre !== 'string' || !NOMBRE_LLAVE.test(nombre)) {
    return Response.json({ error: tr('Pedido de llave inválido.') }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }
  if (accion === 'cancelar') return aLaBandeja(request, '/llave-segura/cancelar', { metodo: 'POST', cuerpo: { conversacion, nombre }, decidir: true })
  if (accion !== 'guardar') return Response.json({ error: tr('accion: guardar o cancelar') }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  if (typeof valor !== 'string' || problemaDelValor(valor)) return Response.json({ error: tr('La llave debe ir en una sola línea.') }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  return aLaBandeja(request, '/llave-segura/guardar', { metodo: 'POST', cuerpo: { conversacion, nombre, valor: valor.trim() }, decidir: true })
}
