// El convertidor de partidas (etapa 2, nodo REPRODUCTOR; CONTRATO §2 de docs/builds/2026-12-02-modelo-del-mundo/etapa-2):
// el gazetteer, de dónde sale cada coordenada, el orden de los pasos, el dado contra el jugador y la idempotencia. Con datos
// de muestra (hermético); al final, si en este equipo ya están las partidas generadas, se revisan todas.
/* eslint-disable @typescript-eslint/no-explicit-any -- el convertidor es JavaScript (.mjs): sus salidas se leen como JSON */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import * as L from '../../scripts/mundo/partidas-lib.mjs'
import * as A from '../../scripts/mundo/partidas-anotaciones.mjs'
import { extraerJson, itemsPorId, preguntaTurno } from '../../scripts/mundo/partidas-modelo.mjs'

type Props = Record<string, unknown>
const punto = (props: Props, lon: number, lat: number) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [lon, lat] } })
const CIUDADES = { features: [
  punto({ nombre_es: 'Washington D. C.', nombre_en: 'Washington', pais_a3: 'USA', poblacion: 4338000, rango: 1, capital: 'pais' }, -77.01, 38.9),
  punto({ nombre_es: 'Pekín', nombre_en: 'Beijing', pais_a3: 'CHN', poblacion: 11106000, rango: 1 }, 116.39, 39.91),
  punto({ nombre_es: 'Moscú', nombre_en: 'Moscow', pais_a3: 'RUS', poblacion: 10452000, rango: 1 }, 37.62, 55.75),
  punto({ nombre_es: 'Jerusalén', nombre_en: 'Jerusalem', pais_a3: 'ISR', poblacion: 1029300, rango: 1 }, 35.21, 31.78),
  punto({ nombre_es: 'Teherán', nombre_en: 'Tehran', pais_a3: 'IRN', poblacion: 7873000, rango: 1 }, 51.42, 35.67),
  punto({ nombre_es: 'Isfahán', nombre_en: 'Isfahan', pais_a3: 'IRN', poblacion: 1628000, rango: 2 }, 51.68, 32.65),
  punto({ nombre_es: 'Roma', nombre_en: 'Rome', pais_a3: 'ITA', poblacion: 3339000, rango: 1 }, 12.48, 41.9),
  punto({ nombre_es: 'Roma', nombre_en: 'Roma', pais_a3: 'AUS', poblacion: 5496, rango: 4 }, 148.8, -26.57),
  punto({ nombre_es: 'Abu Dhabi', nombre_en: 'Abu Dhabi', pais_a3: 'ARE', poblacion: 603492, rango: 1 }, 54.37, 24.47),
  punto({ nombre_es: 'Pokrovsk', nombre_en: 'Pokrovsk', pais_a3: 'RUS', poblacion: 9763, rango: 4 }, 129.14, 61.48),
  punto({ nombre_es: 'Ciudad del Vaticano', nombre_en: 'Vatican City', pais_a3: 'VAT', poblacion: 832, rango: 1 }, 12.45, 41.9),
] }
const PAISES = { features: [
  { type: 'Feature', properties: { iso_a3: 'IRN', nombre_es: 'Irán', nombre_en: 'Iran', etiqueta: [54.27, 32.34] }, geometry: null },
  { type: 'Feature', properties: { iso_a3: 'ISR', nombre_es: 'Israel', nombre_en: 'Israel', etiqueta: [34.87, 30.92] }, geometry: null },
  { type: 'Feature', properties: { iso_a3: 'MLT', nombre_es: 'Malta', nombre_en: 'Malta', etiqueta: [14.44, 35.89] }, geometry: null },
  { type: 'Feature', properties: { iso_a3: 'REU', nombre_es: 'Reunión', nombre_en: 'Réunion', etiqueta: [55.53, -21.13] }, geometry: null },
  { type: 'Feature', properties: { iso_a3: 'POL', nombre_es: 'Polonia', nombre_en: 'Poland', etiqueta: [19.4, 52.1] }, geometry: null },
] }
const FISICO = { features: [punto({ nombre_es: 'Estrecho de Taiwán', nombre_en: 'Taiwan Strait', tipo: 'estrecho' }, 119.39, 24.17)] }
const gaz = L.construirGazetteer({ ciudades: CIUDADES, paises: PAISES, fisico: FISICO }, A)
const convertir = (e: unknown): any => (L.convertirPartida as (...a: unknown[]) => unknown)(e, gaz, A)

test('normalizar: la misma regla que control.ts (sin acentos, mayúsculas ni signos)', () => {
  assert.equal(L.normalizar('  Isfahán '), 'isfahan')
  assert.equal(L.normalizar('EE.UU.'), 'eeuu')
  assert.equal(L.normalizar('Washington D. C.'), 'washington d c')
})

test('resolverNombre: alias, país que desempata, prefijos y anotaciones solo para lo que el gazetteer no tiene', () => {
  assert.equal(L.resolverNombre(gaz, 'Abu Dabi')?.nombre, 'Abu Dhabi')
  assert.equal(L.resolverNombre(gaz, 'Washington')?.nombre, 'Washington D. C.')
  assert.equal(L.resolverNombre(gaz, 'Santa Sede')?.nombre, 'Ciudad del Vaticano')
  assert.equal(L.resolverNombre(gaz, 'Roma')?.pais, 'ITA', 'sin pista, la grande')
  assert.equal(L.resolverNombre(gaz, 'Roma', { pais: 'AUS' })?.pais, 'AUS', 'la pista de país manda')
  assert.equal(L.resolverNombre(gaz, 'sureste de Polonia')?.nombre, 'Polonia')
  const k = L.resolverNombre(gaz, 'Kostiantinivka')!
  assert.equal(k.capa, 'anotacion'); assert.equal(k.pais, 'UKR'); assert.ok(Math.abs(k.lon - 37.71) < 0.05 && Math.abs(k.lat - 48.53) < 0.05)
  assert.equal(L.resolverNombre(gaz, 'Ormuz')?.nombre, 'Estrecho de Ormuz')
  assert.equal(L.resolverNombre(gaz, 'Irán', { tipo: 'pais' })?.capa, 'paises')
  assert.equal(L.resolverNombre(gaz, 'Atlántida'), null)
})

test('lugaresEnTexto: solo nombres con mayúscula, sin palabras comunes, pabellones ni ciudades chicas de otro país', () => {
  const nombres = (t: string, pista = {}) => L.lugaresEnTexto(gaz, t, pista).map((x: { cand: { nombre: string } }) => x.cand.nombre)
  assert.deepEqual(nombres('Israel ataca un complejo del IRGC cerca de Isfahán'), ['Israel', 'Isfahán'])
  assert.deepEqual(nombres('Reunión de trabajo EE.UU.–Cuba en el Vaticano'), ['Ciudad del Vaticano'], '«Reunión» no es la isla')
  assert.deepEqual(nombres('El IRGC retiene un petrolero con bandera de Malta cerca de Larak'), ['Isla de Larak'], 'el pabellón no es el lugar')
  assert.deepEqual(nombres('Rusia avanza hacia Pokrovsk', { paises: ['UKR', 'RUS'] }), ['Pokrovsk'])
  assert.deepEqual(nombres('Rusia avanza hacia Pokrovsk', { paises: ['UKR'] }), [], 'el Pokrovsk de Yakutia no cuenta para un evento de Ucrania')
})

test('actoresEnTexto: con acentos al final de la palabra (iraní, Moscú, emiratí)', () => {
  assert.deepEqual(L.actoresEnTexto('Con mediación emiratí, el Legislativo taiwanés y Moscú; los israelíes'), ['rusia', 'israel', 'golfo', 'taiwan'])
  assert.deepEqual(L.actoresEnTexto('EE.UU. sanciona a GAESA'), ['eeuu', 'cuba'])
})

test('el dado: pasa si cae en o por debajo de 100·p', () => {
  assert.equal(L.umbralDe(0.07), 7); assert.equal(L.umbralDe(0.003), 0.3)
  assert.equal(L.ocurreSegunDado(0.07, 1), true); assert.equal(L.ocurreSegunDado(0.07, 7), true); assert.equal(L.ocurreSegunDado(0.07, 8), false)
  assert.deepEqual(L.preguntasDe('Ataque que impacta la UE (P02); ver también P02 y P11'), ['P02', 'P11'])
})

// ── Una partida de muestra, con la forma del laboratorio ──
const JUGADORES = { jugadores: [
  { id: 'iran', nombre: 'Irán', clase: 'secundario', decisor: 'Mojtaba Khamenei', teatros: ['iran-golfo'] },
  { id: 'eeuu', nombre: 'Estados Unidos', clase: 'emperador', decisor: 'Donald Trump', teatros: ['global'] },
  { id: 'israel', nombre: 'Israel', clase: 'secundario', decisor: 'Benjamin Netanyahu', teatros: ['iran-golfo'] },
] }
const PREGUNTAS = [
  { id: 'P01', pregunta_es: '¿Sigue el alto el fuego Israel–Irán?', fecha_resolucion: '2026-12-31', actores: ['iran', 'israel', 'eeuu'], corta: 'Sigue el alto el fuego Israel–Irán' },
  { id: 'P14', pregunta_es: '¿Acuerdo de Ormuz?', fecha_resolucion: '2027-06-30', actores: ['iran', 'eeuu'] },
]
const turnoMuestra = () => ({
  id: 't1',
  diplomacia: {
    israel: { lectura: 'privado', declaracion_publica: 'Israel no permitirá un arma nuclear iraní. Seguimos con EE.UU.', mensajes_privados: [{ para: 'eeuu', texto: 'No atacaremos esta semana.' }] },
    eeuu: { lectura: '', declaracion_publica: 'El bloqueo sigue.', mensajes_privados: [] },
    iran: { lectura: '', declaracion_publica: 'Ormuz es nuestro.', mensajes_privados: [{ para: 'nadie', texto: 'x' }] },
  },
  acciones: {
    israel: { decisiones: [{ accion: 'No lanzar un ataque unilateral contra Irán. Mantener en alerta a la Fuerza Aérea.', cuando: 'dic', condicion: '' }], respuestas: [], nota_para_mi: '' },
    eeuu: { decisiones: [{ accion: 'Mantener el bloqueo naval', cuando: 'dic', condicion: '' }], respuestas: [], nota_para_mi: '' },
    iran: { decisiones: [], respuestas: [], nota_para_mi: '' },
  },
  arbitro: {
    eventos_inciertos: [
      { evento: 'Ataque aéreo entre Israel e Irán con impacto en territorio del otro (P01)', p: 0.07, dado: 'D1', valor: 1, ocurre: true },
      { evento: 'EE.UU. anuncia el fin del bloqueo', p: 0.02, dado: 'D2', valor: 54, ocurre: false },
    ],
    cronologia: [
      { fecha: '2026-12-28', hecho: 'Irán lanza misiles contra Israel; todos son interceptados.' },
      { fecha: '2026-12-27', hecho: 'Israel ataca un complejo del IRGC cerca de Isfahán.' },
    ],
    estado_del_tablero: 'Se rompió el alto el fuego.',
    resoluciones: { P01: { si: false, fecha: null, explicacion: 'Hubo ataque el 27 dic.' }, P14: { si: false, fecha: null, explicacion: 'Sigue abierta.' } },
  },
  dados: [1, 54],
})
const entrada = (lugaresModelo = {}) => ({ id: 'partida-05', numero: 5, titulo: 'El dado rompe el alto el fuego', jugadores: JUGADORES, preguntas: PREGUNTAS, resultados: { P01: { si: false } }, turnos: [turnoMuestra()], lugaresModelo })

test('convertirPartida: actores por clase con su sede del gazetteer; pasos en el orden del motor', () => {
  const pt = convertir(entrada())
  assert.equal(pt.id, 'fase1-partida-05'); assert.equal(pt.version, L.VERSION_FORMATO)
  assert.deepEqual(pt.actores.map((a: { id: string }) => a.id), ['eeuu', 'iran', 'israel'], 'emperadores primero; luego como en jugadores.json')
  const israel = pt.actores.find((a: { id: string }) => a.id === 'israel')
  assert.equal(israel.sede.nombre, 'Jerusalén'); assert.equal(israel.sede.origen, 'sede'); assert.deepEqual(israel.paises, ['ISR'])
  const t = pt.turnos[0]
  assert.equal(t.desde, '2026-12-02'); assert.equal(t.hasta, '2026-12-31')
  assert.deepEqual(t.pasos.map((p: { tipo: string }) => p.tipo), ['declaracion', 'declaracion', 'declaracion', 'acciones', 'acciones', 'acciones', 'evento', 'evento', 'hecho', 'hecho', 'cierre'])
  assert.deepEqual(t.pasos.map((p: { decide: string }) => p.decide), ['jugador', 'jugador', 'jugador', 'jugador', 'jugador', 'jugador', 'dado', 'dado', 'arbitro', 'arbitro', 'arbitro'])
  assert.deepEqual(t.pasos.map((p: { id: string }) => p.id).slice(0, 2), ['t1-01', 't1-02'])
  // Los hechos van por fecha (el árbitro los escribió desordenados).
  assert.deepEqual(t.pasos.filter((p: { tipo: string }) => p.tipo === 'hecho').map((p: { fecha: string }) => p.fecha), ['2026-12-27', '2026-12-28'])
  // Mensajes a un destinatario que no es jugador no encienden a nadie.
  const decIran = t.pasos.find((p: { tipo: string; actor: string }) => p.tipo === 'declaracion' && p.actor === 'iran')
  assert.deepEqual(decIran.actores, ['iran'])
  const cierre = t.pasos.at(-1)
  assert.equal(cierre.resoluciones[0].estado, 'no', 'P01 vence este turno sin pasar')
  assert.equal(cierre.resoluciones[0].venceEsteTurno, true)
  assert.equal(cierre.resoluciones[1].estado, 'abierta')
})

test('cada evento y hecho trae lugar con lon/lat y de dónde salió; sin modelo, el texto o la sede', () => {
  const t = convertir(entrada()).turnos[0]
  const [e1, e2, h1, h2] = t.pasos.filter((p: { tipo: string }) => p.tipo === 'evento' || p.tipo === 'hecho')
  for (const x of [e1, e2, h1, h2]) { assert.ok(Number.isFinite(x.lugar.lon) && Number.isFinite(x.lugar.lat)); assert.ok(['gazetteer', 'sede', 'anotacion'].includes(x.lugar.origen)) }
  assert.equal(e1.lugar.nombre, 'Israel'); assert.equal(e1.lugar.via, 'texto')
  assert.equal(e2.lugar.origen, 'sede'); assert.equal(e2.lugar.nombre, 'Washington D. C.'); assert.ok(e2.lugar.dudoso, 'la sede como último recurso se marca')
  assert.equal(h1.lugar.nombre, 'Isfahán', 'la ciudad antes que el país')
  assert.equal(e1.coherente, true); assert.equal(e1.umbral, 7); assert.deepEqual(e1.preguntas, ['P01'])
})

test('con el modelo: el nombre que eligió, ubicado por el gazetteer; la cita del jugador solo si es literal', () => {
  const modelo = { t1: {
    E1: { lugar: 'Isfahán', pais: 'IRN', tipo: 'ciudad', actores: ['israel', 'iran'], jugador: { actor: 'israel', cita: 'No lanzar un ataque unilateral contra Irán', sentido: 'en_contra' } },
    E2: { lugar: 'Atlántida', pais: null, tipo: 'ciudad', actores: ['eeuu'], jugador: { actor: 'eeuu', cita: 'Levantar el bloqueo mañana', sentido: 'a_favor' } },
    C1: { lugar: 'Israel', pais: 'ISR', tipo: 'pais', actores: ['iran', 'israel'], jugador: null },
  } }
  const t = convertir(entrada(modelo)).turnos[0]
  const e1 = t.pasos.find((p: { tipo: string; dado: string }) => p.tipo === 'evento' && p.dado === 'D1')
  assert.equal(e1.lugar.nombre, 'Isfahán'); assert.equal(e1.lugar.via, 'modelo'); assert.equal(e1.lugar.origen, 'gazetteer')
  assert.deepEqual(e1.actores, ['israel', 'iran'])
  assert.deepEqual(e1.jugador, { actor: 'israel', cita: 'No lanzar un ataque unilateral contra Irán', sentido: 'en_contra', decision: 'No lanzar un ataque unilateral contra Irán. Mantener en alerta a la Fuerza Aérea.', encima: true })
  const e2 = t.pasos.find((p: { tipo: string; dado: string }) => p.tipo === 'evento' && p.dado === 'D2')
  assert.equal(e2.jugador, undefined, 'una cita que no existe en las decisiones no entra')
  assert.match(e2.lugar.dudoso, /Atlántida/)
})

test('idempotente: la misma entrada da el mismo archivo, byte por byte', () => {
  const a = JSON.stringify(convertir(entrada())), b = JSON.stringify(convertir(entrada()))
  assert.equal(a, b)
  assert.equal(L.huella(a), L.huella(b))
})

test('verificar: cuenta coordenadas por origen y lista dudosos e incoherentes', () => {
  const pt = convertir(entrada())
  const v = L.verificar([pt]) as unknown as { conLugar: number; sinLugar: string[]; incoherentes: string[]; dudosos: string[]; porOrigen: Record<string, number> }
  assert.equal(v.conLugar, 4); assert.equal(v.sinLugar.length, 0); assert.equal(v.incoherentes.length, 0)
  assert.equal(v.porOrigen.gazetteer + (v.porOrigen.sede ?? 0) + (v.porOrigen.anotacion ?? 0), 4)
  assert.ok(v.dudosos.length >= 1)
  assert.match(L.reporteTexto(v as never), /Eventos y hechos con coordenada: 4 de 4/)
})

test('la pregunta al modelo: nombres de lugar, nunca coordenadas; su respuesta se filtra a la forma esperada', () => {
  const t = turnoMuestra()
  const q = preguntaTurno({ partida: 'partida-05', turno: L.TURNOS_FASE1[0], actores: JUGADORES.jugadores, acciones: t.acciones, arbitro: t.arbitro })
  assert.match(q, /E1: Ataque aéreo/); assert.match(q, /C2 \(2026-12-27\)/); assert.match(q, /Nunca des coordenadas/)
  const r = itemsPorId(extraerJson('```json\n{"items":[{"id":"E1","lugar":"Isfahán","pais":"irn","tipo":"ciudad","actores":["israel",3],"jugador":null},{"id":"X9","lugar":"y"}]}\n```')) as Record<string, any>
  assert.deepEqual(Object.keys(r), ['E1']); assert.equal(r.E1.pais, 'IRN'); assert.deepEqual(r.E1.actores, ['israel'])
})

// ── Las partidas reales de este equipo (si ya se generaron con partidas.mjs) ──
const DIR = path.join(process.env.ARBRAIN_MUNDO_DIR || path.join(homedir(), '.local/share/arbrain/mundo'), 'juego/partidas')
const hay = existsSync(path.join(DIR, 'indice.json'))
test('las partidas generadas: cada evento y hecho en tierra firme de coordenadas, pasos en orden y dados coherentes', { skip: !hay && 'sin partidas generadas en este equipo' }, () => {
  const indice = JSON.parse(readFileSync(path.join(DIR, 'indice.json'), 'utf8'))
  assert.ok(indice.partidas.length >= 6)
  const ORDEN = ['declaracion', 'acciones', 'evento', 'hecho', 'cierre']
  for (const e of indice.partidas.filter((x: { origen: string }) => x.origen === 'fase-1')) {
    const pt = JSON.parse(readFileSync(path.join(DIR, e.archivo.split('?')[0].split('/').pop()), 'utf8'))
    assert.equal(pt.turnos.length, 3, pt.id)
    for (const t of pt.turnos) {
      const tipos = t.pasos.map((p: { tipo: string }) => ORDEN.indexOf(p.tipo))
      assert.deepEqual(tipos, [...tipos].sort((a: number, b: number) => a - b), `${pt.id} ${t.id}: los pasos en el orden del motor`)
      assert.equal(t.pasos.at(-1).tipo, 'cierre')
      for (const p of t.pasos) {
        assert.equal(p.decide, p.tipo === 'declaracion' || p.tipo === 'acciones' ? 'jugador' : p.tipo === 'evento' ? 'dado' : 'arbitro')
        if (p.tipo === 'evento') assert.ok(p.coherente, `${pt.id} ${p.id}: dado coherente con p`)
        if (p.tipo !== 'evento' && p.tipo !== 'hecho') continue
        assert.ok(p.lugar && p.lugar.lon >= -180 && p.lugar.lon <= 180 && p.lugar.lat >= -90 && p.lugar.lat <= 90, `${pt.id} ${p.id}: lugar`)
        assert.ok(['gazetteer', 'sede', 'anotacion'].includes(p.lugar.origen), `${pt.id} ${p.id}: origen`)
      }
    }
  }
})
