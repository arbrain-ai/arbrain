/**
 * Cuándo y cómo vuelve a Codex el resultado de lo delegado (23 dic 2026): con reloj propio y sin procesos, las reglas que
 * `retorno-codex.test.ts` no puede esperar (una hora, dos días, veinticuatro avisos seguidos).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Database from 'better-sqlite3'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ChatJournal, type TurnIdentity, type TurnRecord } from './journal.js'
import { Despertadores, TOPES, dispararVencidos } from './despertadores.js'
import { clave, turnosVigentes } from './relevo-codex.js'
import type { ChatJobInput } from './chat-job.js'
import { revisarSubagentes, type Observacion } from '../cabina/aviso-subagentes.js'
import type { Subagente } from '../cabina/cuerpo.js'

const T0 = Date.parse('2026-12-23T10:00:00Z')
const MIN = 60_000, HORA = 60 * MIN
const sala = { owner: 'persona-ficticia', account: 'yt', conversationId: 'sala-A' }
const origen = { ...sala, hiloCodex: 'hilo-1', turnoOrigen: 'pedido' }
const base = { source: 'desktop' as const, overrides: { model: null, effort: null, fast: false, ultracode: false }, codexSelection: { model: 'gpt-sim', effort: 'medium', serviceTier: 'default' } }

let dir: string, db: Database.Database, j: ChatJournal, d: Despertadores, ahora: number, vigentes: (() => Set<string> | null) | undefined, bitacora: string[]
const reloj = () => ahora
const log = { info: () => {}, warn: (_o: object, m: string) => { bitacora.push(m) } }
/** Abrir otra vez la misma base es reiniciar el servidor. */
function abrir() { if (db?.open) db.close(); db = new Database(join(dir, 'qa.sqlite')); j = new ChatJournal(db, reloj); d = new Despertadores(db, reloj, () => vigentes?.() ?? null) }
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'avisos-codex-')); ahora = T0; vigentes = undefined; bitacora = []; abrir() })
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

const pulso = () => dispararVencidos(d, j, log)
const humano = (turnId: string, c = sala) => { const t = { ...c, turnId }; j.accept(t, { message: `mensaje ${turnId}`, ...base }); return t }
const aviso = (nombre: string, o: typeof origen = origen, extra = '') => d.avisar(o, `Subagente «${nombre}» (agenteId 900001, claude) · estado: TERMINÓ · su proceso terminó el turno 1.\n${extra}Su última respuesta:\nentrega de ${nombre}`, 'subagente', `clave-${nombre}`)
/** Lo que hace el corredor con un turno. `nativo` = el motor lo recibió. */
function correr(t: TurnIdentity, estado: 'completed' | 'failed' | 'interrupted' = 'completed', { nativo = true, texto = 'ok' } = {}) {
  expect(j.claim(t, 'corredor')).toBe(true)
  j.transition(t, 'running')
  if (nativo) j.bindNative(t, 'hilo-1', `n-${t.turnId}`)
  j.complete(t, { turnId: t.turnId, userMessage: (j.get(t)!.input as ChatJobInput).message, assistantMessage: texto }, { text: texto, status: estado }, estado)
}
const enFila = () => j.queued(50)
const datos = (t: TurnRecord) => (t.input as ChatJobInput).despertador!
/** Lo que la web llega a pintar: los turnos con entrega sin marcar como interna. */
const publicados = () => (db.prepare(`SELECT turn_id FROM chat_runtime_delivery WHERE delivered_at IS NULL`).all() as { turn_id: string }[]).map(x => x.turn_id)
const entregas = () => (db.prepare(`SELECT id, estado, entrega, intentos, due_at AS due, motivo FROM chat_despertadores ORDER BY rowid`).all() as { id: string; estado: string; entrega: string | null; intentos: number; due: number; motivo: string | null }[])

describe('cuándo sale', () => {
  it('espera a que la conversación esté libre, en fila o en curso, y sobrevive a un reinicio', () => {
    const charla = humano('charla')
    aviso('ficha')
    expect(pulso()).toBe(0) // la persona espera en la fila
    j.claim(charla, 'corredor'); j.transition(charla, 'running')
    expect(pulso()).toBe(0)
    j.transition(charla, 'waiting') // Levy le preguntó algo
    abrir()
    expect(pulso()).toBe(0)
    expect(enFila()).toEqual([])
    j.complete(charla, {}, { text: 'ok' })
    expect(pulso()).toBe(1)
    expect(pulso()).toBe(0)
    expect(enFila().map(t => datos(t).texto)).toEqual([expect.stringContaining('entrega de ficha')])
    expect(enFila()[0].input).toMatchObject({ codexSelection: base.codexSelection, despertador: { hiloCodex: 'hilo-1', tipo: 'subagente' } })
  })

  it('una conversación ocupada con muchos en espera no le quita su lugar a otra', () => {
    humano('charla')
    for (let i = 0; i < 30; i++) aviso(`a${i}`)
    const otra = { ...origen, conversationId: 'sala-B', hiloCodex: 'hilo-B' }
    ahora += 1000
    aviso('b', otra)
    expect(pulso()).toBe(1)
    expect(enFila().map(t => t.conversationId).sort()).toEqual(['sala-A', 'sala-B'])
    expect(enFila().find(t => t.conversationId === 'sala-B')!.input).toMatchObject({ despertador: { hiloCodex: 'hilo-B' } })
  })

  it('muchos a la vez salen por tandas, en orden, sin repetir ni perder ninguno', () => {
    correr(humano('pedido'))
    for (let i = 0; i < 19; i++) { ahora += 10; aviso(`n${i}`) }
    const vistos: string[] = []
    for (let tanda = 0; tanda < 5; tanda++) {
      ahora += MIN
      if (!pulso()) break
      const [t] = enFila()
      expect(enFila()).toHaveLength(1)
      vistos.push(...[...datos(t).texto.matchAll(/entrega de (n\d+)/g)].map(m => m[1]))
      expect((t.input as ChatJobInput).message).toMatch(/^\[Aviso del motor s-\w+ · \d subagentes que lanzaste desde esta conversación cerraron su turno/)
      correr(t)
    }
    expect(vistos).toEqual(Array.from({ length: 19 }, (_, i) => `n${i}`))
    expect(entregas().every(x => x.estado === 'hecho')).toBe(true)
  })

  it('el tope por hora aplaza y junta; al liberarse salen todos en un turno', () => {
    for (let i = 0; i < TOPES.disparosPorHoraPorConversacion; i++) { correr(humano(`h${i}`)); aviso(`x${i}`); expect(pulso()).toBe(1); correr(enFila()[0]); ahora += MIN }
    for (const x of ['a', 'b', 'c']) aviso(x)
    expect(pulso()).toBe(0)
    expect(bitacora).toContain('subagentes: avisos en pausa')
    expect(d.listar(sala)).toHaveLength(3)
    expect(d.listar(sala)[0].motivo).toMatch(/En pausa: 12 despertares/)
    ahora = T0 + HORA
    expect(pulso()).toBe(0)
    ahora += 1
    expect(pulso()).toBe(1)
    expect(datos(enFila()[0]).avisos).toHaveLength(3)
    expect(entregas().filter(x => x.estado === 'frenado')).toEqual([])
  })

  it('una cadena que nadie supervisa se detiene, y sigue en cuanto la persona escribe', () => {
    correr(humano('pedido'))
    // Levy delega otra vez en cada despertar: aviso → delega → aviso…
    for (let i = 0; i < TOPES.avisosSinPersona; i++) { ahora += 6 * MIN; aviso(`eslabón ${i}`); expect(pulso()).toBe(1); correr(enFila()[0]) }
    ahora += 6 * MIN
    aviso('uno más')
    for (let i = 0; i < 20; i++) { expect(pulso()).toBe(0); ahora += 10 * MIN }
    expect(d.listar(sala)[0].motivo).toMatch(/avisos seguidos sin un mensaje tuyo/)
    correr(humano('buenos días'))
    ahora += MIN
    expect(pulso()).toBe(1)
    expect(datos(enFila()[0]).texto).toContain('entrega de uno más')
  })
})

describe('si el motor no lo recibe', () => {
  it('vuelve a la fila con espera creciente, sin una burbuja de error por tropiezo, y llega una vez', () => {
    correr(humano('pedido')); aviso('ficha')
    const esperas: number[] = []
    for (let i = 0; i < 6; i++) {
      expect(pulso()).toBe(1)
      correr(enFila()[0], 'failed', { nativo: false, texto: '' })
      expect(pulso()).toBe(0)
      const [x] = entregas()
      expect(x).toMatchObject({ estado: 'pendiente', intentos: i + 1, entrega: null, motivo: expect.stringMatching(/se vuelve a intentar/) })
      esperas.push(x.due - ahora)
      ahora = x.due
    }
    expect(esperas).toEqual([15_000, MIN, 5 * MIN, 15 * MIN, HORA, HORA])
    expect(publicados()).toEqual(['pedido'])
    abrir()
    expect(pulso()).toBe(1)
    const [t] = enFila()
    expect((t.input as ChatJobInput).message).toMatch(/· llegó hace 141 min y esperó su turno\]/)
    correr(t)
    ahora += 2 * HORA
    expect(pulso()).toBe(0)
    expect(entregas()[0]).toMatchObject({ estado: 'hecho', entrega: 'entregado' })
    expect(publicados()).toEqual(['pedido', t.turnId])
  })

  it('si la conversación vuelve a responder, no espera al siguiente intento', () => {
    correr(humano('pedido')); aviso('ficha')
    for (let i = 0; i < 5; i++) { expect(pulso()).toBe(1); correr(enFila()[0], 'failed', { nativo: false }); pulso(); ahora = entregas()[0].due }
    pulso(); correr(enFila()[0], 'failed', { nativo: false }); pulso()
    expect(entregas()[0].due - ahora).toBe(HORA)
    ahora += 10 * MIN
    expect(pulso()).toBe(0)
    correr(humano('ya entré')) // reconectó la cuenta y escribió
    ahora += 30_000
    expect(pulso()).toBe(1)
  })

  it('a las 48 h el último intento se enseña con su error y ya no insiste', () => {
    correr(humano('pedido')); aviso('ficha')
    pulso(); correr(enFila()[0], 'failed', { nativo: false })
    pulso()
    ahora = T0 + TOPES.avisoCaducaMs + 1
    expect(pulso()).toBe(1)
    const [t] = enFila()
    expect(datos(t).ultimo).toBe(true)
    correr(t, 'failed', { nativo: false })
    ahora += 5 * HORA
    expect(pulso()).toBe(0)
    expect(entregas()[0]).toMatchObject({ estado: 'hecho', entrega: 'falló' })
    expect(publicados()).toEqual(['pedido', t.turnId])
  })

  it('lo que el motor sí recibió nunca se repite: se enseña como quedó, a nombre del aviso', () => {
    correr(humano('pedido')); aviso('ficha')
    pulso()
    const [t] = enFila()
    correr(t, 'failed')
    aviso('segunda'); pulso()
    const [caido] = enFila()
    j.claim(caido, 'corredor'); j.transition(caido, 'running'); j.bindNative(caido, 'hilo-1', 'n-2')
    j.append(caido, 'e1', { type: 'text_delta', text: 'Iba en esto' })
    j.markWorkerStopped('corredor')
    expect(j.interruptOrphanedUncertain(() => true)).toEqual([caido.turnId])
    ahora += 3 * HORA
    expect(pulso()).toBe(0)
    expect(entregas().map(x => x.entrega)).toEqual(['falló', 'incierto'])
    expect(publicados()).toEqual(['pedido', t.turnId, caido.turnId])
    const cierre = JSON.parse((db.prepare('SELECT payload_json AS p FROM chat_runtime_delivery WHERE turn_id = ?').get(caido.turnId) as { p: string }).p)
    expect(cierre).toMatchObject({ assistantMessage: expect.stringContaining('Iba en esto'), origen: { tipo: 'despertador', etiqueta: expect.stringContaining('«segunda»') } })
  })

  it.each([['antes de pedir el turno', false], ['con el turno ya pedido', true]])('el proceso murió %s: solo se reintenta sin duda', (_caso, pedido) => {
    correr(humano('pedido')); aviso('ficha'); pulso()
    const [t] = enFila()
    j.claim(t, 'corredor'); j.transition(t, 'running')
    if (pedido) j.append(t, 'e1', { type: 'status', status: 'requesting' })
    j.markWorkerStopped('corredor'); j.interruptOrphanedUncertain(() => true)
    pulso()
    expect(entregas()[0]).toMatchObject(pedido ? { estado: 'hecho', entrega: 'incierto' } : { estado: 'pendiente', intentos: 1 })
    expect(publicados().includes(t.turnId)).toBe(pedido)
  })

  it('cede ante la persona y sigue en el turno que lo retoma; si ella lo detiene, ahí queda', () => {
    correr(humano('pedido')); aviso('ficha'); pulso()
    const [t] = enFila()
    j.claim(t, 'corredor'); j.transition(t, 'running'); j.bindNative(t, 'hilo-1', 'n-1')
    const charla = humano('charla')
    expect(j.cederADaniel(charla, () => 'retomado')).not.toBeNull()
    j.complete(t, {}, { text: '' }, 'interrupted')
    correr(charla)
    expect(pulso()).toBe(0)
    expect(enFila().map(x => x.turnId)).toEqual(['retomado'])
    expect(entregas()[0]).toMatchObject({ estado: 'hecho', entrega: null })
    j.requestCancellation({ ...sala, turnId: 'retomado' })
    ahora += 3 * HORA
    expect(pulso()).toBe(0)
    expect(entregas()[0]).toMatchObject({ estado: 'hecho', entrega: 'detenido' })
    expect(enFila()).toEqual([])
  })
})

describe('qué vuelve', () => {
  const listo: Observacion = { vivo: true, trabajando: false, ultimaActividad: T0, ultimaRespuesta: 'Resultado', pregunta: null }
  const sub = (id: number, extra: Partial<Subagente> = {}): Subagente => ({ id, nombre: `e${id}`, harness: 'claude', encargo: 'algo', cwd: '/tmp/x', creado: new Date(T0).toISOString(), modo: 'sin-pantalla', turno: 1, entrega: 'entregado', avisarA: { ...origen }, ...extra })
  let registro: Subagente[], obs: Record<number, Observacion>
  const vigia = () => revisarSubagentes({ registro: async () => registro, observar: async s => obs[s.id] ?? listo, anotar: async (s, c) => { Object.assign(registro.find(x => x.id === s.id)!, c) },
    avisar: (o, texto, k) => { d.avisar(o, texto, 'subagente', k) }, relevos: j.relevos, alFallar: (s, e) => { bitacora.push(`${s.id}: ${(e as Error).message}`) } }, ahora)
  const enviados = () => d.listar(sala, true).map(x => /«(.+?)»/.exec(x.texto)![1]).sort()
  beforeEach(() => { obs = {}; correr(humano('pedido')) })

  it('de lo que marcó la versión anterior, solo lo que seguía en curso; ni un reinicio ni una fecha nueva reviven lo viejo', async () => {
    const vieja = { avisarA: { ...origen, soloOrigen: true as const } }
    registro = [sub(1, vieja), sub(2, vieja), sub(3, vieja), sub(4, { avisarA: { ...origen, conversationId: 'sala-B', soloOrigen: true } })]
    obs = { 1: { ...listo, ultimaActividad: T0 - HORA }, 2: { ...listo, trabajando: true, ultimaActividad: null, ultimaRespuesta: null }, 3: { ...listo, ultimaActividad: T0 - 30_000 }, 4: { ...listo, ultimaActividad: T0 - HORA } }
    expect(await vigia()).toBe(1) // el 3 cerró durante el relevo del servidor
    expect(enviados()).toEqual(['e3'])
    obs[1] = { ...listo, ultimaActividad: T0 + HORA } // alguien tocó su bitácora
    obs[2] = { ...listo, ultimaActividad: T0 + HORA }
    // un guion que copia el origen de otro encargo, marca incluida, después de encender el retorno
    registro.push(sub(5, { avisarA: { ...registro[1].avisarA! }, creado: new Date(T0 + HORA).toISOString() }))
    obs[5] = { ...listo, trabajando: true, ultimaActividad: null, ultimaRespuesta: null }
    ahora += HORA; abrir()
    expect(await vigia()).toBe(1)
    obs[5] = { ...listo, ultimaActividad: ahora + 1 }
    ahora += MIN; abrir()
    expect(await vigia()).toBe(1)
    expect(await vigia()).toBe(0)
    expect(enviados()).toEqual(['e2', 'e3', 'e5'])
    expect(d.listar({ ...sala, conversationId: 'sala-B' }, true)).toEqual([])
  })

  it('una pregunta de antes de encender el retorno ya la vio alguien: no despierta a nadie ahora', async () => {
    registro = [sub(1, { avisarA: { ...origen, soloOrigen: true } })]
    obs[1] = { ...listo, ultimaActividad: T0 - HORA, ultimaRespuesta: '¿Sigo?', pregunta: '¿Sigo?' }
    expect(await vigia()).toBe(0)
    ahora += HORA; abrir()
    expect(await vigia()).toBe(0)
    expect(enviados()).toEqual([])
  })

  it('cada uno a su conversación, su cuenta y su dueño', async () => {
    const salas = [origen, { ...origen, conversationId: 'sala-B' }, { ...origen, account: 'codex' }, { ...origen, owner: 'otra-persona' }]
    registro = salas.map((o, i) => sub(i + 1, { avisarA: o }))
    expect(await vigia()).toBe(4)
    expect(pulso()).toBe(4)
    expect(enFila().map(t => [t.owner, t.account, t.conversationId, /«(.+?)»/.exec(datos(t).texto)![1]].join()).sort()).toEqual(
      salas.map((o, i) => [o.owner, o.account, o.conversationId, `e${i + 1}`].join()).sort())
  })

  it('un encargo que no se puede revisar no detiene a los que siguen', async () => {
    registro = [sub(1, { avisarA: { ...origen, owner: '' } }), sub(2)]
    expect(await vigia()).toBe(1)
    expect(enviados()).toEqual(['e2'])
    expect(bitacora[0]).toMatch(/^1: Falta la conversación/)
  })

  it('en silencio no vuelve su cierre; la pregunta que lo detiene sí, a Levy, una vez, y espera su turno', async () => {
    registro = [sub(1, { avisarA: { ...origen, sinAviso: true } }), sub(2, { avisarA: { ...origen, sinAviso: true } })]
    obs[2] = { ...listo, ultimaRespuesta: '¿Sigo?', pregunta: '¿Sigo?' }
    const charla = humano('charla')
    expect(await vigia()).toBe(1); abrir(); expect(await vigia()).toBe(0)
    expect(enviados()).toEqual(['e2'])
    expect(pulso()).toBe(0) // la persona va primero
    correr(charla)
    expect(pulso()).toBe(1)
    expect((enFila()[0].input as ChatJobInput).message).toMatch(/un subagente que lanzaste desde esta conversación te pregunta algo[\s\S]*PREGUNTA PARA TI[\s\S]*¿Sigo\?[\s\S]*Lo lanzaste sin aviso/)
  })

  it('si alguien la contesta antes de que salga, Levy no la recibe dos veces', async () => {
    registro = [sub(1)]
    vigentes = () => turnosVigentes(registro)
    obs[1] = { ...listo, ultimaRespuesta: '¿Sigo?', pregunta: '¿Sigo?' }
    const charla = humano('charla')
    expect(await vigia()).toBe(1)
    registro[0].turno = 2 // la persona le contestó desde el Taller, o Levy en el turno de la charla
    correr(charla)
    expect(pulso()).toBe(0)
    expect(entregas()[0]).toMatchObject({ estado: 'cancelado', motivo: 'atendido antes del aviso' })
  })

  it.each(['lo cerró', 'lo retomó'])('si Levy %s antes de que salga su aviso, no se lo repiten', async caso => {
    registro = [sub(1), sub(2)]
    vigentes = () => turnosVigentes(registro)
    const charla = humano('charla')
    expect(await vigia()).toBe(2)
    expect(pulso()).toBe(0)
    Object.assign(registro[0], caso === 'lo cerró' ? { cerrado: new Date(ahora).toISOString() } : { turno: 2 })
    correr(charla)
    expect(pulso()).toBe(1)
    expect(datos(enFila()[0]).texto).toContain('«e2»')
    expect(datos(enFila()[0]).texto).not.toContain('«e1»')
    expect(entregas()[0]).toMatchObject({ estado: 'cancelado', motivo: 'atendido antes del aviso' })
  })

  it('el sistema lo cerró sin que nadie lo viera: su aviso sale igual', () => {
    expect(turnosVigentes([sub(1, { cerrado: 'x', fin: 'desapareció del motor' })]).has(clave(origen, sub(1)))).toBe(true)
  })

  it('un relevo pedido con el aviso todavía sin salir se queda con la entrega', async () => {
    const s = sub(1, { cwd: dir })
    registro = [s]
    const charla = humano('charla')
    j.claim(charla, 'corredor'); j.transition(charla, 'running'); j.bindNative(charla, 'hilo-1', 'n-2')
    expect(await vigia()).toBe(1)
    j.relevos.pedir(charla, { objetivo: 'Concluir', acuerdos: '', restricciones: '', tareas: [{ agenteId: 1 }] }, registro)
    expect(entregas()[0]).toMatchObject({ estado: 'cancelado', motivo: 'lo tomó el relevo' })
    expect(await vigia()).toBe(1) // ahora lo recibe el relevo
    expect(j.relevos.espera(origen, s)).toBe(false)
    j.complete(charla, {}, { text: 'ok' })
    expect(await vigia()).toBe(0)
    expect(pulso()).toBe(0)
  })
})

it('la base de una versión anterior gana las columnas sin perder lo pendiente', () => {
  db.exec(`DROP TABLE chat_despertadores; CREATE TABLE chat_despertadores (id TEXT PRIMARY KEY, owner TEXT NOT NULL, account TEXT NOT NULL, conversation_id TEXT NOT NULL, texto TEXT NOT NULL, due_at INTEGER NOT NULL, cada_ms INTEGER, restantes INTEGER,
    disparos INTEGER NOT NULL DEFAULT 0, estado TEXT NOT NULL CHECK(estado IN ('pendiente','hecho','cancelado','frenado')), motivo TEXT, creado_at INTEGER NOT NULL, ultimo_disparo_at INTEGER, ultimo_turn_id TEXT, hilo_codex TEXT, tipo TEXT NOT NULL DEFAULT 'despertador');
    INSERT INTO chat_despertadores (id, owner, account, conversation_id, texto, due_at, estado, creado_at, tipo) VALUES ('s-viejo', 'persona-ficticia', 'default', 'sala-C', 'Subagente «z» · estado: TERMINÓ', ${T0}, 'pendiente', ${T0}, 'subagente')`)
  abrir(); abrir()
  expect(pulso()).toBe(1) // un aviso de Claude sale como siempre
  expect(enFila()[0]).toMatchObject({ account: 'default', conversationId: 'sala-C' })
})

it('un proceso que cierra bien mientras lo miran no se reporta como caído', async () => {
  process.env.ARBRAIN_CONFIG_DIR = dir
  const { observarSinPantalla } = await import('../cabina/sin-pantalla.js')
  mkdirSync(join(dir, 'subagentes'))
  const ruta = join(dir, 'subagentes', '900001.jsonl')
  writeFileSync(ruta, `{"arbrain":"inicio","en":${T0},"texto":"x"}\n{"type":"result","subtype":"success","session_id":"s","result":"Hecho."}\n`)
  // sale justo entre la lectura de su bitácora y la comprobación de que vive: su marca ya está escrita
  const kill = vi.spyOn(process, 'kill').mockImplementation(() => { appendFileSync(ruta, `{"arbrain":"salida","codigo":0,"en":${T0 + 5}}\n`); throw Object.assign(new Error('no existe'), { code: 'ESRCH' }) })
  try {
    expect(await observarSinPantalla({ id: 900001, nombre: 'x', harness: 'claude', encargo: 'x', cwd: '/tmp/x', creado: '', modo: 'sin-pantalla', pid: 4242, turno: 1 }))
      .toMatchObject({ trabajando: false, error: null, ultimaRespuesta: 'Hecho.', ultimaActividad: T0 + 5, motivo: expect.stringMatching(/salió con código 0/) })
  } finally { kill.mockRestore(); delete process.env.ARBRAIN_CONFIG_DIR }
})
