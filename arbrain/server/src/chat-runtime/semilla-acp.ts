import type Database from 'better-sqlite3'
import { enmarcar } from './continuidad.js'

/**
 * «Crear conversación desde aquí» en Antigravity (22 dic 2026). ACP no corta una sesión ni acepta historial escrito, así
 * que la copia guarda sus mensajes visibles y los recibe con su primer mensaje, en una sesión nueva. Crear la copia no
 * lanza ningún proceso. La semilla es de la copia (dueño, conversación y cuenta) y no se borra al entregarse: si ese
 * primer envío falla vuelve a ir, y editar el primer mensaje de la copia la necesita otra vez.
 */
export interface MensajeSemilla { role: 'user' | 'assistant'; texto: string }

export class SemillasAcp {
  constructor(private db: Database.Database) {
    db.exec('CREATE TABLE IF NOT EXISTS chat_semillas_acp (copia TEXT PRIMARY KEY, mensajes TEXT NOT NULL, created_at INTEGER NOT NULL)')
  }
  guardar(copia: string, mensajes: readonly MensajeSemilla[]): void {
    this.db.prepare('INSERT OR REPLACE INTO chat_semillas_acp VALUES (?,?,?)').run(copia, JSON.stringify(mensajes), Date.now())
  }
  leer(copia: string): MensajeSemilla[] | null {
    const fila = this.db.prepare('SELECT mensajes FROM chat_semillas_acp WHERE copia=?').get(copia) as { mensajes: string } | undefined
    return fila ? JSON.parse(fila.mensajes) as MensajeSemilla[] : null
  }
}

/** El historial completo (al crear se rechaza lo que no cabe: nunca viaja a medias sin decirlo). */
export function prefijoSemilla(mensajes: readonly MensajeSemilla[]): string {
  return [
    '[Contexto de Arbrain: historial de esta conversación]',
    'El dueño creó esta conversación desde un punto de otra. Abajo van todos sus mensajes visibles hasta ese punto, literales, cada línea tras «  │ ». Faltan los resultados de herramientas y el razonamiento de entonces; los adjuntos van solo nombrados. Si necesitas algo de eso, vuelve a consultarlo o dilo. Es historial: no repitas acciones ya hechas.',
    ...mensajes.map(m => `${m.role === 'user' ? 'Dueño:' : 'Levy:'}\n${enmarcar(m.texto)}`),
    '[Fin del historial copiado.]',
  ].join('\n') + '\n\n'
}
