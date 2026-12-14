import test from 'node:test'
import assert from 'node:assert/strict'
import { Guardian } from '../../src/features/planning/autoguardado'
import { datosDeMovimiento } from '../../src/features/planning/semana-horas'
import { CALENDARIO_RUTINA, movida, rutinaDeAgenda, rutinaOculta } from '../../src/features/planning/rutinas'
import type { MutationResult, PlanEvent, PlanMutation, PlanningSnapshot } from '../../src/features/planning/types'

/*
 * 3 dic 2026, el dueño: «en el calendario arrastré el evento del gym 9:30 a 11, y desapareció!!». Hacia las 10:00, en el Día, movió
 * «GYM · Pierna» (ocurrencia de una serie del calendario de la rutina) a las 11:00. Google lo guardó; la app lo escondió: la regla
 * «la rutina no se ve a futuro» (rutinas.ts) lo trató como rutina que todavía no empieza. Se recorre la cadena real del arrastre:
 * la pluma de la rejilla (`datosDeMovimiento`) → el guardián del autoguardado (capa optimista) → la escritura confirmada → la
 * lectura de Google → el filtro de Día y Semana (`rutinaDeAgenda` + `rutinaOculta`), a las 10:00.
 */
const AHORA = Date.parse('2026-12-03T10:00:00-06:00')
const OWNER = 'owner'

function evento(id: string, title: string, start: string, end: string, extra: Partial<PlanEvent> = {}): PlanEvent {
  return { id: `google:s:${id}`, externalId: id, kind: 'event', sourceId: 's', account: 'a@example.test', calendarId: CALENDARIO_RUTINA,
    title, description: '', location: '', start, end, allDay: false, timeZone: 'America/Mexico_City', etag: `"${id}-1"`,
    recurringEventId: null, recurrence: [], editable: true, attendees: [], meetUrl: null, ...extra }
}
/** La serie del GYM de la semana (una ocurrencia por día; la del jueves es la que se mueve). */
function semanaGym(): PlanEvent[] {
  return ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map(d => {
    const id = `gym_${d.replaceAll('-', '')}T153000Z`
    return evento(id, 'GYM · Pierna', `${d}T09:30:00-06:00`, `${d}T11:30:00-06:00`, { recurringEventId: 'gym', originalStart: `${d}T09:30:00-06:00` })
  })
}
const snapshotDe = (events: PlanEvent[]): PlanningSnapshot => ({ ownerId: OWNER, range: { from: '2026-11-30T00:00:00-06:00', to: '2026-12-07T00:00:00-06:00' },
  sources: [], events, tasks: [], projects: [], sections: [], health: [] } as unknown as PlanningSnapshot)
/** ¿Se ve en el Día y la Semana? El mismo filtro que `visibleSemanaDia` de PlanningCalendar (sin el interruptor «Rutina a futuro»). */
const seVe = (eventos: PlanEvent[], id: string) => {
  const rutina = rutinaDeAgenda(eventos), e = eventos.find(x => x.id === id)
  assert.ok(e, `${id} no está en lo leído`)
  return !rutinaOculta(e, rutina, AHORA)
}

/** Arrastra `item` a [inicio, fin) por la pluma real; Google responde como lo hace al mover una ocurrencia (mismo id, `originalStart` intacto). */
async function arrastrar(eventos: PlanEvent[], item: PlanEvent, inicio: string, fin: string) {
  let confirmado: PlanEvent | null = null
  const g = new Guardian({ ownerId: () => OWNER, demora: 10_000, onCambio: () => {}, onFallo: () => {},
    escribir: async (m: PlanMutation): Promise<MutationResult> => {
      confirmado = { ...item, start: String(m.data!.start), end: String(m.data!.end), etag: `"${item.externalId}-2"` }
      return { ok: true, event: confirmado } as MutationResult
    } })
  g.editar({ item, data: datosDeMovimiento(item, new Date(inicio), new Date(fin)) })
  const optimista = g.aplicar(snapshotDe(eventos)).events
  assert.equal(await g.vaciar(item.id), true)
  const leido = eventos.map(e => e.id === item.id ? confirmado! : e)
  return { optimista, leido }
}

test('mover una ocurrencia de la rutina a más tarde no la esconde: ni al soltar ni al releer de Google', async () => {
  const eventos = semanaGym(), hoy = eventos[3]
  assert.ok(seVe(eventos, hoy.id), 'a las 10:00 el GYM de las 9:30 ya empezó: se ve')
  assert.ok(!seVe(eventos, eventos[4].id), 'el de mañana sigue siendo rutina a futuro (la regla del 26 oct no cambia)')
  const { optimista, leido } = await arrastrar(eventos, hoy, '2026-12-03T11:00:00-06:00', '2026-12-03T13:00:00-06:00')
  const movidoOpt = optimista.find(e => e.id === hoy.id)!
  assert.equal(Date.parse(movidoOpt.start), Date.parse('2026-12-03T11:00:00-06:00'), 'la capa optimista lo pinta a las 11:00')
  assert.ok(seVe(optimista, hoy.id), 'al soltar (capa optimista) sigue a la vista a las 11:00')
  assert.ok(seVe(leido, hoy.id), 'tras releer a Google (11:00, originalStart 9:30) sigue a la vista')
  assert.ok(movida(leido.find(e => e.id === hoy.id)!), 'cuenta como movida')
  assert.ok(!seVe(leido, eventos[4].id), 'las demás ocurrencias futuras siguen ocultas')
})

test('mover un evento simple (sin serie) a más tarde lo deja a la vista', async () => {
  const eventos = [...semanaGym(), evento('suelto', '🎬 Grabar · video del show', '2026-12-03T09:00:00-06:00', '2026-12-03T09:45:00-06:00')]
  const suelto = eventos.at(-1)!
  const { optimista, leido } = await arrastrar(eventos, suelto, '2026-12-03T14:00:00-06:00', '2026-12-03T14:45:00-06:00')
  assert.ok(seVe(optimista, suelto.id) && seVe(leido, suelto.id))
  assert.ok(!movida(leido.find(e => e.id === suelto.id)!), 'sin serie no hay «movida»: nunca fue rutina')
})

test('devolver la ocurrencia a su hora original la vuelve rutina (si aún no empieza, se oculta como siempre)', async () => {
  const eventos = semanaGym(), manana = eventos[4]
  const ida = await arrastrar(eventos, manana, '2026-12-04T12:00:00-06:00', '2026-12-04T14:00:00-06:00')
  assert.ok(seVe(ida.leido, manana.id), 'movida: se ve')
  const vuelta = await arrastrar(ida.leido, ida.leido.find(e => e.id === manana.id)!, '2026-12-04T09:30:00-06:00', '2026-12-04T11:30:00-06:00')
  assert.ok(!seVe(vuelta.leido, manana.id), 'en su hora de siempre es rutina otra vez')
})
