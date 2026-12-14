// El reproductor por dentro (etapa 2, nodo REPRODUCTOR): moverse por pasos y turnos, el reloj, el estado hacia afuera, los
// textos que se leen mirando y lo que se enciende y a dónde mira la cámara en cada tipo de paso (src/features/mundo/partida.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as P from '../../src/features/mundo/partida'

const lugar = (nombre: string, lon: number, lat: number, pais: string | null = null, capa = 'ciudades'): P.LugarPartida =>
  ({ nombre, lon, lat, origen: 'gazetteer', via: 'texto', capa, pais, fuente: 'Natural Earth · ciudades' })
const actor = (id: string, corto: string, paises: string[], sede: P.LugarPartida): P.ActorPartida => ({ id, nombre: corto, corto, clase: 'secundario', decisor: '', teatros: [], sede, paises })
const ACTORES = [
  actor('eeuu', 'EE.UU.', ['USA'], lugar('Washington D. C.', -77, 38.9, 'USA')),
  actor('israel', 'Israel', ['ISR'], lugar('Jerusalén', 35.2, 31.8, 'ISR')),
  actor('iran', 'Irán', ['IRN'], lugar('Teherán', 51.4, 35.7, 'IRN')),
  actor('golfo', 'Golfo', ['SAU', 'QAT', 'OMN', 'ARE'], lugar('Riad', 46.7, 24.6, 'SAU')),
]
const base = { actores: [] as string[], fecha: '2026-12-02' }
const turno = (id: string, n: number, desde: string, hasta: string): P.TurnoPartida => ({
  id, n, desde, hasta, dados: [], pasos: ([
    { ...base, tipo: 'declaracion', decide: 'jugador', actor: 'israel', actores: ['israel', 'eeuu', 'golfo'], declaracion: 'Israel no permitirá que Irán tenga un arma nuclear. Seguimos con EE.UU. Ambos lo saben.', mensajes: [{ para: 'eeuu', texto: 'a' }, { para: 'golfo', texto: 'b' }], lectura: '' },
    { ...base, tipo: 'acciones', decide: 'jugador', actor: 'israel', actores: ['israel'], decisiones: [{ accion: 'No lanzar un ataque unilateral contra Irán. Mantener en alerta máxima a la Fuerza Aérea, a Aman y al Mosad durante todo diciembre', cuando: 'dic', condicion: '' }], respuestas: [], nota: '' },
    { ...base, tipo: 'evento', decide: 'dado', actor: null, actores: ['israel', 'iran'], texto: 'Ataque aéreo entre Israel e Irán (P01)', p: 0.07, dado: 'D1', valor: 1, ocurre: true, umbral: 7, coherente: true, preguntas: ['P01'], lugar: lugar('Isfahán', 51.7, 32.6, 'IRN'),
      jugador: { actor: 'israel', cita: 'No lanzar un ataque unilateral contra Irán', sentido: 'en_contra', decision: 'No lanzar…', encima: true } },
    { ...base, tipo: 'evento', decide: 'dado', actor: null, actores: ['eeuu', 'iran'], texto: 'EE.UU. levanta el bloqueo', p: 0.02, dado: 'D2', valor: 54, ocurre: false, umbral: 2, coherente: true, preguntas: [], lugar: lugar('Washington D. C.', -77, 38.9, 'USA') },
    { ...base, tipo: 'hecho', decide: 'arbitro', actor: null, actores: ['israel', 'iran'], fecha: '2026-12-27', texto: 'Israel ataca un complejo del IRGC cerca de Isfahán. Irán confirma explosiones.', lugar: lugar('Isfahán', 51.7, 32.6, 'IRN') },
    { ...base, tipo: 'cierre', decide: 'arbitro', actor: null, actores: [], fecha: hasta, tablero: '…', resoluciones: [
      { id: 'P01', estado: 'no', si: false, fecha: null, vence: '2026-12-31', venceEsteTurno: true, explicacion: 'Hubo ataque.' },
      { id: 'P14', estado: 'abierta', si: false, fecha: null, vence: '2027-06-30', venceEsteTurno: false, explicacion: '' },
    ] },
  ] as unknown as Omit<P.Paso, 'id' | 'n'>[]).map((p, i) => ({ ...p, id: `${id}-${String(i + 1).padStart(2, '0')}`, n: i })) as P.Paso[],
})
const PT: P.Partida = {
  version: 1, id: 'fase1-partida-05', origen: 'fase-1', numero: 5, titulo: 'El dado rompe el alto el fuego', desde: '2026-12-02', hasta: '2027-06-30', fuente: null,
  actores: ACTORES, preguntas: [{ id: 'P01', pregunta: '¿Sigue el alto el fuego?', corta: 'Sigue el alto el fuego Israel–Irán', fecha_resolucion: '2026-12-31', actores: [], teatro: null }],
  resultado: [], turnos: [turno('t1', 1, '2026-12-02', '2026-12-31'), turno('t2', 2, '2027-01-01', '2027-03-31'), turno('t3', 3, '2027-04-01', '2027-06-30')],
}

test('normalizarPartida e índice: una partida a medias no tumba el globo', () => {
  assert.equal(P.normalizarPartida(PT), PT)
  assert.equal(P.normalizarPartida({ id: 'x', turnos: [], actores: [] }), null)
  assert.equal(P.normalizarPartida(null), null)
  assert.deepEqual(P.normalizarIndice({ version: 1, partidas: [{ id: 'a', archivo: '/x' }, { nada: 1 }] })?.partidas.length, 1)
  assert.equal(P.normalizarIndice({}), null)
})

test('moverPaso cruza de turno y se queda en los extremos; moverTurno va al principio', () => {
  assert.deepEqual(P.moverPaso(PT, { t: 0, p: 5 }, 1), { t: 1, p: 0 })
  assert.deepEqual(P.moverPaso(PT, { t: 1, p: 0 }, -1), { t: 0, p: 5 })
  assert.deepEqual(P.moverPaso(PT, { t: 0, p: 0 }, -1), { t: 0, p: 0 })
  assert.deepEqual(P.moverPaso(PT, { t: 2, p: 5 }, 1), { t: 2, p: 5 })
  assert.deepEqual(P.moverTurno(PT, { t: 0, p: 3 }, 1), { t: 1, p: 0 })
  assert.deepEqual(P.moverTurno(PT, { t: 1, p: 3 }, -1), { t: 1, p: 0 }, 'atrás desde la mitad: al principio del mismo turno')
  assert.deepEqual(P.moverTurno(PT, { t: 1, p: 0 }, -1), { t: 0, p: 0 })
  assert.deepEqual(P.moverTurno(PT, { t: 2, p: 0 }, 1), { t: 2, p: 5 }, 'en el último turno, al cierre')
  assert.deepEqual(P.acotar(PT, { t: 9, p: -3 }), { t: 2, p: 0 })
  assert.equal(P.esUltimo(PT, { t: 2, p: 5 }), true)
  assert.equal(P.primeroDe(PT, 0, 'evento'), 2)
})

test('estadoDe cuenta desde 1 y dice quién mueve (solo si es un jugador)', () => {
  assert.deepEqual(P.estadoDe(PT, { t: 0, p: 1 }, false), { id: 'fase1-partida-05', titulo: 'El dado rompe el alto el fuego', turno: 1, turnos: 3, paso: 2, pasos: 6, fecha: '2026-12-02', reproduciendo: false, actor: 'Israel' })
  assert.equal(P.estadoDe(PT, { t: 0, p: 2 }, true).actor, null)
  assert.equal(P.estadoDe(PT, { t: 0, p: 4 }, true).fecha, '2026-12-27')
  assert.equal(P.estadoDe(PT, { t: 0, p: 5 }, true).fecha, '2026-12-31', 'el cierre es el último día del turno')
})

test('el reloj: fechas del calendario de la partida, sin zona horaria', () => {
  assert.deepEqual(P.partesFecha('2026-12-27'), { dia: '27', mes: 'dic', anio: '2026' })
  assert.equal(P.fechaCorta('2027-01-01'), '1 ene 2027')
  assert.equal(P.fechaCorta('2027-01-01', 'en'), 'Jan 1, 2027')
  assert.equal(P.diasEntre('2026-12-02', '2027-06-30'), 210)
})

test('textos que se leen mirando: la primera oración (sin cortar EE.UU.), cláusulas y recortes en palabra', () => {
  assert.equal(P.primeraFrase('Israel no permitirá un arma nuclear. Seguimos con EE.UU.'), 'Israel no permitirá un arma nuclear.')
  assert.equal(P.primeraFrase('EE.UU. sanciona a GAESA. La Habana pospone.'), 'EE.UU. sanciona a GAESA.')
  assert.equal(P.primeraFrase('La moratoria la verifica EE.UU. Ambos gobiernos la confirman.', 200), 'La moratoria la verifica EE.UU. Ambos gobiernos la confirman.')
  assert.ok(P.primeraFrase('a '.repeat(200), 40).length <= 40)
  assert.equal(P.recortar('uno dos tres cuatro cinco', 16), 'uno dos tres…')
  assert.equal(P.clausula('Mantener el bloqueo naval'), 'Mantener el bloqueo naval')
  assert.equal(P.clausula('No lanzar un ataque unilateral contra Irán. Mantener en alerta máxima a la Fuerza Aérea, a Aman y al Mosad', 76), 'No lanzar un ataque unilateral contra Irán')
  assert.equal(P.porcentaje(0.07), '7 %'); assert.equal(P.porcentaje(0.003), '0.3 %')
})

test('describirPaso: una línea por tipo, con el dado contra el jugador', () => {
  assert.match(P.describirPaso(PT, PT.turnos[0].pasos[0]), /^Israel habla: «Israel no permitirá.*mensajes privados a EE.UU., Golfo$/)
  assert.match(P.describirPaso(PT, PT.turnos[0].pasos[2]), /El dado \(D1\).*p 7 %, salió 1: ocurre · en Isfahán · le pasó por encima a Israel/)
  assert.match(P.describirPaso(PT, PT.turnos[0].pasos[5]), /Cierre del turno: P01 no/)
  assert.match(P.describirPartida(P.estadoDe(PT, { t: 0, p: 2 }, false), PT), /^Partida «El dado rompe el alto el fuego» · turno 1 de 3, paso 3 de 6 · 2 dic 2026 · en pausa · El dado/)
})

test('focoDe: el jugador en oro con arcos a quien le escribe; el dado en lavanda; el árbitro con su rastro', () => {
  const centro = (iso: string): P.Punto | null => ({ ISR: [34.9, 30.9], IRN: [54.3, 32.3], USA: [-98, 39] } as Record<string, P.Punto>)[iso] ?? null
  const habla = P.focoDe(PT, { t: 0, p: 0 }, centro)
  assert.deepEqual(habla.oro, ['ISR']); assert.deepEqual(habla.tocados, [])
  assert.deepEqual(habla.arcos.map(a => a.para), ['eeuu', 'golfo'])
  assert.deepEqual(habla.arcos[0].de, [35.2, 31.8], 'el arco sale de la sede')
  assert.deepEqual(habla.mirar[0], [34.9, 30.9], 'la cámara mira el país del que habla')
  assert.deepEqual(habla.destinos.map(d => d.nombre), ['EE.UU.', 'Golfo'])
  const dado = P.focoDe(PT, { t: 0, p: 2 }, centro)
  assert.deepEqual(dado.oro, ['ISR'], 'el jugador al que el dado le pasó por encima, en oro')
  assert.deepEqual(dado.tocados, ['IRN'], 'lo demás que toca el dado, en lavanda')
  assert.deepEqual(dado.mirar[0], [51.7, 32.6])
  assert.deepEqual(dado.pines.map(p => [p.tipo, p.actual, p.ocurre, p.valor]), [['dado', true, true, 1]])
  const sinJugador = P.focoDe(PT, { t: 0, p: 3 }, centro)
  assert.deepEqual(sinJugador.oro, []); assert.deepEqual(sinJugador.tocados, ['USA', 'IRN'])
  assert.deepEqual(sinJugador.pines.map(p => [p.actual, p.ocurre]), [[false, true], [true, false]], 'el rastro del turno: lo anterior chico')
  const hecho = P.focoDe(PT, { t: 0, p: 4 }, centro)
  assert.equal(hecho.pines.at(-1)?.tipo, 'hecho')
  const cierre = P.focoDe(PT, { t: 0, p: 5 }, centro)
  assert.deepEqual(cierre.mirar, []); assert.equal(cierre.pines.length, 3); assert.ok(cierre.pines.every(p => !p.actual))
})

test('la cámara: el encuadre abarca a todos y pesa doble al protagonista; los arcos siguen el círculo máximo', () => {
  const e = P.encuadre([[35, 31], [-77, 39]], 20)!
  assert.ok(e.grados > 100 && e.grados <= 180)
  const solo = P.encuadre([[51.7, 32.6]], 16)!
  assert.equal(solo.grados, 16); assert.ok(Math.abs(solo.lon - 51.7) < 1e-6 && Math.abs(solo.lat - 32.6) < 1e-6)
  assert.equal(P.encuadre([]), null)
  assert.ok(Math.abs(P.distanciaAngular([0, 0], [90, 0]) - 90) < 1e-9)
  const arco = P.arcoGeodesico([35.2, 31.8], [-77, 38.9])
  assert.deepEqual(arco[0].map(v => +v.toFixed(6)), [35.2, 31.8]); assert.ok(Math.abs(arco.at(-1)![1] - 38.9) < 1e-6)
  assert.ok(Math.max(...arco.map(q => q[1])) > 45, 'el círculo máximo Jerusalén–Washington sube hacia el Atlántico norte')
  // Sobre el antimeridiano no hay saltos de 360°.
  const pacifico = P.arcoGeodesico([139.7, 35.7], [-122.4, 37.8])
  for (let i = 1; i < pacifico.length; i++) assert.ok(Math.abs(pacifico[i][0] - pacifico[i - 1][0]) < 20)
  assert.equal(P.arcosGeo([{ de: [0, 0], a: [10, 0], tipo: 'mensaje', para: 'x' }]).features[0].geometry.type, 'LineString')
})

test('reproducir: el dado que le pasa por encima a un jugador se queda más; el cierre, lo que más', () => {
  const d = PT.turnos[0].pasos.map(P.duracionPaso)
  assert.ok(d[2] > d[3], 'Israel contra el dado dura más que un dado que no pasa')
  assert.equal(Math.max(...d), d[5])
  assert.ok(d.every(x => x >= 2000 && x <= 8000))
})

test('el cierre: lo que vence (o ya pasó) al frente; lo demás en chips', () => {
  const { vencen, resto } = P.resolucionesDelCierre(PT.turnos[0].pasos[5] as P.PasoCierre)
  assert.deepEqual(vencen.map(r => r.id), ['P01']); assert.deepEqual(resto.map(r => r.id), ['P14'])
  assert.equal(P.palabraEstado('si'), 'sí')
})
