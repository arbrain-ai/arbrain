/**
 * Conversaciones que se quedaron con el nombre de un comando («/effort low», «/model …»): propone el de su primer mensaje
 * real (22 dic 2026). Las nuevas ya nacen bien (src/features/chat/lib/titulo-comando.ts); esto es para las que ya existían.
 *
 *   npx tsx scripts/titulos-comando.ts                    simulacro: lista id, título actual y propuesto. No escribe nada.
 *   npx tsx scripts/titulos-comando.ts --aplicar          escribe los propuestos.
 *   … --env <ruta>                                         otro archivo de credenciales (por defecto, .env.local).
 *
 * Un nombre puesto a mano no se toca: solo entra la que se llama, letra por letra, como un comando enviado en ella. Al
 * aplicar, cada escritura exige que el título siga siendo el que se listó.
 */
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { esComandoSinEncargo, tituloTrasComando } from '../src/features/chat/lib/titulo-comando'

export interface Fila { id: string; title: string | null }
/** Lo mínimo que el script le pide a la base: así las pruebas usan una de mentira. */
export interface Base {
  /** Conversaciones cuyo título empieza con «/». */
  conBarra(): Promise<Fila[]>
  /** Mensajes de la persona en esa conversación, del más viejo al más nuevo. */
  mensajes(id: string): Promise<string[]>
  /** Cambia el título solo si sigue siendo `anterior`; dice si lo cambió. */
  renombrar(id: string, anterior: string, nuevo: string): Promise<boolean>
}
export interface Propuesta { id: string; actual: string; propuesto: string }

/** Solo lee. `sinMensaje`: nacieron con un comando y nadie les escribió nada más; se quedan como están. */
export async function proponer(base: Omit<Base, 'renombrar'>): Promise<{ propuestas: Propuesta[]; sinMensaje: number }> {
  const propuestas: Propuesta[] = []
  let sinMensaje = 0
  for (const { id, title } of await base.conBarra()) {
    if (!title || !esComandoSinEncargo(title)) continue
    const propuesto = tituloTrasComando(title, await base.mensajes(id))
    if (propuesto) propuestas.push({ id, actual: title, propuesto })
    else sinMensaje++
  }
  return { propuestas, sinMensaje }
}

export async function correr(base: Base, args: readonly string[], decir: (linea: string) => void = console.log) {
  const aplicar = args.includes('--aplicar')
  const { propuestas, sinMensaje } = await proponer(base)
  for (const p of propuestas) decir(`${p.id}  «${p.actual}»  →  «${p.propuesto}»`)
  let cambiadas = 0
  if (aplicar) for (const p of propuestas) {
    if (await base.renombrar(p.id, p.actual, p.propuesto)) cambiadas++
    else decir(`${p.id}  cambió de nombre mientras tanto: se queda como está.`)
  }
  decir(aplicar
    ? `${cambiadas} de ${propuestas.length} renombradas. ${sinMensaje} sin propuesta.`
    : `Simulacro: ${propuestas.length} por renombrar y ${sinMensaje} sin propuesta. No se escribió nada; con --aplicar se escriben.`)
  return { propuestas, cambiadas }
}

async function baseReal(env: string): Promise<Base> {
  const { createClient } = await import('@supabase/supabase-js')
  const v = Object.fromEntries(fs.readFileSync(env, 'utf8').split('\n').filter((l) => l.includes('=') && !l.trimStart().startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')] }))
  const db = createClient(v.NEXT_PUBLIC_SUPABASE_URL!, v.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
  const PAGINA = 500
  const todas = async <T,>(pagina: (desde: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> => {
    const filas: T[] = []
    for (;;) {
      const { data, error } = await pagina(filas.length)
      if (error) throw new Error(error.message)
      const lote = (data ?? []) as T[]
      filas.push(...lote)
      if (lote.length < PAGINA) return filas
    }
  }
  return {
    conBarra: () => todas<Fila>((d) => db.from('chat_sessions').select('id, title').like('title', '/%').order('id').range(d, d + PAGINA - 1)),
    mensajes: async (id) => (await todas<{ content: string | null }>((d) => db.from('chat_messages').select('content').eq('session_id', id).eq('role', 'user')
      .order('created_at').order('id').range(d, d + PAGINA - 1))).map((m) => m.content ?? ''),
    renombrar: async (id, anterior, nuevo) => {
      const { data, error } = await db.from('chat_sessions').update({ title: nuevo }).eq('id', id).eq('title', anterior).select('id')
      if (error) throw new Error(error.message)
      return (data ?? []).length === 1
    },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), i = args.indexOf('--env')
  const desconocido = args.find((a, n) => a !== '--aplicar' && a !== '--env' && !(i >= 0 && n === i + 1))
  if (desconocido) { console.error(`No conozco «${desconocido}». Sin argumentos es simulacro; --aplicar escribe.`); process.exit(2) }
  baseReal(i >= 0 ? args[i + 1] : '.env.local').then((base) => correr(base, args)).catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
}
