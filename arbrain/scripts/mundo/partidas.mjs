#!/usr/bin/env node
// Las partidas para el globo (2 dic 2026, obra docs/builds/2026-12-02-modelo-del-mundo/etapa-2, nodo REPRODUCTOR; formato en
// el CONTRATO §2 de esa etapa y en arbrain/src/features/mundo/partida.ts).
//
// Lee las partidas del laboratorio (SOLO LECTURA) y los datos del planeta, y escribe en DIR_MUNDO/juego/partidas/ una partida
// normalizada por archivo y su indice.json, que el globo pide por /api/mundo/juego/partidas/…. Reproducible e idempotente:
// la salida no lleva hora; un archivo solo se reescribe si su contenido cambió.
//
//   node arbrain/scripts/mundo/partidas.mjs                 convierte con lo que haya en el caché del modelo y verifica
//   node arbrain/scripts/mundo/partidas.mjs --modelo        además pregunta al modelo lo que falte (≤ 30 llamadas, 3 a la vez)
//   node arbrain/scripts/mundo/partidas.mjs --verificar     solo verifica lo ya escrito (no escribe)
//   --lab <dir>      otra carpeta con la misma forma (partidas/partida-XX/tN/…, jugadores/jugadores.json, motor/preguntas.json);
//                    así se convierte también una partida del motor v2. Por defecto ARBRAIN_MUNDO_LAB o la fase 1.
//   --origen <id>    prefijo de los ids (por defecto «fase1»).
//   --solo <texto>   con --modelo, solo los turnos cuya clave lo contenga (p. ej. partida-05/t1).
//   --tope <n>       con --modelo, cuántas llamadas como máximo en esta corrida (nunca más de 30).
//
// DIR_MUNDO = ARBRAIN_MUNDO_DIR o ~/.local/share/arbrain/mundo.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as L from './partidas-lib.mjs'
import * as A from './partidas-anotaciones.mjs'
import { correrFaltantes, modeloDefault, preguntaTurno, SISTEMA, TOPE_LLAMADAS } from './partidas-modelo.mjs'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const valor = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d }
const LAB = path.resolve(valor('--lab', process.env.ARBRAIN_MUNDO_LAB || path.join(homedir(), 'Developer/labs/mapa-mundo-ia/2026-12-02-fase-1')))
const ORIGEN = valor('--origen', 'fase1')
const DIR_MUNDO = process.env.ARBRAIN_MUNDO_DIR || path.join(homedir(), '.local/share/arbrain/mundo')
const SALIDA = path.join(DIR_MUNDO, 'juego/partidas')
const CACHE = path.join(AQUI, 'partidas-lugares.json')
const conModelo = args.includes('--modelo')
const soloVerificar = args.includes('--verificar')
const corto = (p) => p.startsWith(homedir()) ? `~${p.slice(homedir().length)}` : p

const leerJson = async (p) => JSON.parse(await readFile(p, 'utf8'))
const leerSiHay = async (p, d = null) => existsSync(p) ? leerJson(p) : d
const json = (x) => JSON.stringify(x, null, 1) + '\n'

/** Escribe solo si cambió (la ETag del servidor y el caché del navegador siguen valiendo). */
async function escribir(ruta, texto) {
  const antes = existsSync(ruta) ? await readFile(ruta, 'utf8') : null
  if (antes === texto) return false
  await mkdir(path.dirname(ruta), { recursive: true })
  await writeFile(ruta, texto)
  return true
}

/** Las preguntas cortas de ENTREGA.md («Sigue el alto el fuego Israel–Irán»), si el laboratorio la tiene. */
async function cortasDe(lab) {
  const p = path.join(lab, 'ENTREGA.md')
  if (!existsSync(p)) return {}
  const out = {}
  for (const m of (await readFile(p, 'utf8')).matchAll(/^\|\s*(P\d{2})\s*\|\s*([^|]+?)\s*\|/gm)) out[m[1]] = m[2].replace(/\s*\([^)]*\)\s*$/, '').trim()
  return out
}

async function leerPartidaLab(dir) {
  const turnos = []
  for (const t of (await readdir(dir)).filter(n => /^t\d+$/.test(n)).sort()) {
    const base = path.join(dir, t)
    const porActor = async (sub) => {
      const out = {}
      const d = path.join(base, sub)
      if (!existsSync(d)) return out
      for (const f of (await readdir(d)).filter(n => n.endsWith('.json')).sort()) out[f.slice(0, -5)] = (await leerJson(path.join(d, f))).respuesta ?? {}
      return out
    }
    turnos.push({ id: t, diplomacia: await porActor('diplomacia'), acciones: await porActor('acciones'), arbitro: (await leerSiHay(path.join(base, 'arbitro.json'), {})).respuesta ?? {}, dados: await leerSiHay(path.join(base, 'dados.json'), []) })
  }
  return turnos
}

async function main() {
  if (!existsSync(path.join(LAB, 'partidas'))) throw new Error(`No encuentro ${corto(LAB)}/partidas`)
  const vec = path.join(DIR_MUNDO, 'vectores')
  const [ciudades, paises, fisico] = await Promise.all(['ciudades', 'paises', 'fisico'].map(n => leerJson(path.join(vec, `${n}.geojson`))))
  const gaz = L.construirGazetteer({ ciudades, paises, fisico }, A)
  const jugadores = await leerJson(path.join(LAB, 'jugadores/jugadores.json'))
  const cortas = await cortasDe(LAB)
  const preguntas = (await leerSiHay(path.join(LAB, 'motor/preguntas.json'), [])).map(q => ({ ...q, corta: cortas[q.id] ?? null }))
  const resultados = (await leerSiHay(path.join(LAB, 'partidas/resultados.json'), {})).por_partida ?? {}
  const nombres = (await readdir(path.join(LAB, 'partidas'))).filter(n => /^partida-\d+$/.test(n)).sort()
  // Otra corrida (el motor v2) puede traer su calendario: [{ id: 't1', desde: 'AAAA-MM-DD', hasta: 'AAAA-MM-DD' }, …].
  const calendario = (await leerSiHay(path.join(LAB, 'partidas/turnos.json'), null)) ?? L.TURNOS_FASE1

  if (soloVerificar) {
    const indice = await leerJson(path.join(SALIDA, 'indice.json'))
    const ps = await Promise.all(indice.partidas.map(p => leerJson(path.join(SALIDA, p.archivo.split('?')[0].split('/').pop()))))
    console.log(L.reporteTexto(L.verificar(ps)))
    return
  }

  // Lo que el modelo ya contestó (versionado en git) y lo que falta preguntar.
  const cache = (await leerSiHay(CACHE, null)) ?? { version: 1, nota: 'Respuestas del modelo (partidas-modelo.mjs): el lugar de cada suceso por NOMBRE; la coordenada la pone el gazetteer.', turnos: {} }
  const lab = []
  for (const n of nombres) lab.push({ n, turnos: await leerPartidaLab(path.join(LAB, 'partidas', n)) })
  const actoresBase = L.actoresDe(jugadores, gaz, A)
  const pendientes = []
  for (const { n, turnos } of lab) for (const t of turnos) {
    const def = calendario.find(x => x.id === t.id) ?? { id: t.id, desde: '', hasta: '' }
    const pregunta = preguntaTurno({ partida: n, turno: def, actores: actoresBase, acciones: t.acciones, arbitro: t.arbitro })
    const clave = `${ORIGEN}/${n}/${t.id}`
    const h = L.huella(SISTEMA + '\n' + pregunta)
    if (cache.turnos[clave]?.huella !== h) pendientes.push({ clave, pregunta, huella: h })
  }
  let llamadas = null
  if (pendientes.length && conModelo) {
    const modelo = modeloDefault()
    console.log(`[partidas] ${pendientes.length} turnos sin respuesta del modelo; pregunto a ${modelo} (3 a la vez, tope ${TOPE_LLAMADAS})`)
    const solo = valor('--solo', null)
    const cola = solo ? pendientes.filter(p => solo.split(',').some(x => p.clave.includes(x))) : pendientes
    llamadas = await correrFaltantes(cola, {
      modelo, tope: Math.min(TOPE_LLAMADAS, Number(valor('--tope', TOPE_LLAMADAS)) || TOPE_LLAMADAS),
      guardar: async (clave, registro) => {
        cache.turnos[clave] = registro
        const orden = Object.fromEntries(Object.keys(cache.turnos).sort().map(k => [k, cache.turnos[k]]))
        await writeFile(CACHE, json({ ...cache, turnos: orden }))
      },
    })
    console.log(`[partidas] modelo: ${llamadas.hechas} de ${llamadas.pedidas} llamadas${llamadas.fallidas.length ? `, ${llamadas.fallidas.length} fallidas` : ''}${llamadas.limite ? ' · AVISO DE LÍMITE: me detuve' : ''}`)
  } else if (pendientes.length) {
    console.log(`[partidas] ${pendientes.length} turnos sin respuesta del modelo en el caché: van con el texto y la sede (corre con --modelo para preguntarle)`)
  }

  // Convertir.
  const partidas = []
  const entradaIndice = []
  for (const { n, turnos } of lab) {
    const numero = Number(n.split('-')[1])
    const lugaresModelo = {}
    for (const t of turnos) {
      const c = cache.turnos[`${ORIGEN}/${n}/${t.id}`]
      // Una respuesta vieja (de otra pregunta) no se usa: mejor sin modelo que con lugares de otro texto.
      const pregunta = preguntaTurno({ partida: n, turno: calendario.find(x => x.id === t.id) ?? { id: t.id, desde: '', hasta: '' }, actores: actoresBase, acciones: t.acciones, arbitro: t.arbitro })
      if (c && c.huella === L.huella(SISTEMA + '\n' + pregunta)) lugaresModelo[t.id] = c.items
    }
    const pt = L.convertirPartida({
      id: n, numero, titulo: (ORIGEN === 'fase1' ? A.TITULOS[n] : null) ?? null, jugadores, preguntas, resultados: resultados[n] ?? {}, turnos, lugaresModelo, calendario,
      fuente: { laboratorio: corto(LAB), carpeta: `partidas/${n}`, formato: 'FORMATO.md', modelo: Object.keys(lugaresModelo).length ? `lugares de ${Object.keys(lugaresModelo).length} turnos por el modelo (partidas-lugares.json)` : null },
    }, gaz, A)
    pt.id = `${ORIGEN}-${n}`
    pt.origen = ORIGEN === 'fase1' ? 'fase-1' : ORIGEN
    const texto = json(pt)
    const h = L.huella(texto).slice(0, 10)
    const archivo = `${pt.id}.json`
    const cambio = await escribir(path.join(SALIDA, archivo), texto)
    partidas.push(pt)
    entradaIndice.push({ id: pt.id, origen: pt.origen, numero, titulo: pt.titulo, turnos: pt.turnos.length, desde: pt.desde, hasta: pt.hasta,
      pasos: pt.turnos.reduce((s, t) => s + t.pasos.length, 0), archivo: `/api/mundo/juego/partidas/${archivo}?v=${h}`, huella: h })
    console.log(`[partidas] ${archivo} ${cambio ? 'escrito' : 'sin cambios'} · ${pt.turnos.map(t => `${t.id} ${t.pasos.length} pasos`).join(', ')}`)
  }
  // El índice conserva las partidas de otros orígenes (p. ej. del motor v2) que ya estuvieran.
  const previo = (await leerSiHay(path.join(SALIDA, 'indice.json'), null))?.partidas ?? []
  const otras = previo.filter(p => p.origen !== (ORIGEN === 'fase1' ? 'fase-1' : ORIGEN))
  const indice = { version: L.VERSION_FORMATO, nota: 'Partidas para el globo (arbrain/scripts/mundo/partidas.mjs). Formato: arbrain/src/features/mundo/partida.ts.', partidas: [...otras, ...entradaIndice].sort((a, b) => String(a.id).localeCompare(String(b.id))) }
  const cambioIndice = await escribir(path.join(SALIDA, 'indice.json'), json(indice))
  console.log(`[partidas] indice.json ${cambioIndice ? 'escrito' : 'sin cambios'} · ${indice.partidas.length} partidas en ${corto(SALIDA)}`)
  console.log('')
  console.log(L.reporteTexto(L.verificar(partidas)))
  if (llamadas) console.log(`\nLlamadas al modelo en esta corrida: ${llamadas.hechas}${llamadas.fallidas.length ? ` (+${llamadas.fallidas.length} fallidas: ${llamadas.fallidas.join(' | ')})` : ''}`)
}

main().catch(e => { console.error(`[partidas] ${e.message}`); process.exit(1) })
