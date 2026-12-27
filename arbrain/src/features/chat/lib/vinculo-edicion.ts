import type { SupabaseClient } from '@supabase/supabase-js'
import { vinculoEdicion } from './versiones-mensaje'

/** Completa `metadata.editTurnId` en la fila de Daniel si se guardó sin él. Devuelve el error, o null si quedó bien. */
export async function completarVinculo(db: Pick<SupabaseClient, 'from'>, sessionId: string, turnId: string, editTurnId: unknown): Promise<string | null> {
  const vinculo = vinculoEdicion(editTurnId, turnId)
  if (!vinculo.editTurnId) return null
  const { data, error } = await db.from('chat_messages').select('id, metadata')
    .eq('session_id', sessionId).eq('metadata->>turnId', turnId).eq('role', 'user')
  if (error) return error.message
  // Una fila en Postgres (índice único); la base local del alumno no lo tiene y puede traer dos.
  for (const fila of (data ?? []) as Array<{ id: string; metadata: Record<string, unknown> | null }>) {
    if (fila.metadata?.editTurnId) continue
    const { error: fallo } = await db.from('chat_messages').update({ metadata: { ...fila.metadata, ...vinculo } }).eq('id', fila.id).eq('session_id', sessionId)
    if (fallo) return fallo.message
  }
  return null
}
