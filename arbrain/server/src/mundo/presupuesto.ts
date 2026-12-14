/**
 * Presupuesto de llamadas al modelo (riel de la etapa 2: un tope de llamadas de agente para las corridas del motor y
 * nunca más de 3 a la vez). Cada proceso `claude` que se lanza CUENTA, salga bien o mal, y queda en un registro JSONL
 * en `DIR_MUNDO/partidas/<config.json → presupuesto.registro>` (como `motor/costos.jsonl` de la fase 1).
 *
 * - Al tope, el motor se NIEGA: no lanza la llamada y detiene la corrida, que queda «corriendo» (fuera de la tabla) y se
 *   reanuda con `--corrida <id>` cuando alguien con permiso suba `presupuesto.llamadas`.
 * - Un límite de uso de la suscripción detiene todo: rate_limit_event con estado distinto de `allowed` y
 *   `allowed_warning` (p. ej. `rejected`), o un error de límite. Se reporta, no se insiste; código 3 y `--corrida`.
 *   `allowed_warning` NO detiene (3 dic 2026, autorizado por Daniel): su `utilizacion` queda en la línea de costo.
 *
 * Va como envoltura del lanzador: vale para el motor v1, el v2 y el directo, y las pruebas lo ejercen con un `claude`
 * falso sin tocar el registro real.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { ConfigCasa } from './datos.js'
import { leerStream, type Lanzador } from './modelo.js'

export class Detenido extends Error {
  constructor(readonly motivo: 'presupuesto' | 'limite', mensaje: string) { super(mensaje); this.name = 'Detenido' }
}
export const esDetenido = (e: unknown): e is Detenido => e instanceof Detenido

/** Una llamada en el registro. Se anota al LANZARLA (así cuenta aunque el proceso padre muera) y se completa al terminar. */
export interface LineaCosto {
  n: number
  etiqueta: string
  rol: string | null
  actor: string | null
  modeloPedido: string | null
  lanzada: string
  /** Lo que sigue llega al terminar; queda null si el proceso no terminó dentro del motor. */
  terminada: string | null
  modeloEfectivo: string | null
  apiKeySource: string | null
  segundos: number | null
  tokens: number | null
  costoListaUsd: number | null
  codigo: number | null
  error: string | null
  limite: string | null
  /** Utilización de la ventana (0..1) y estado que reportó el rate_limit_event de esta llamada, si vino. */
  utilizacion?: number | null
  estadoLimite?: string | null
}
type Lanzamiento = Pick<LineaCosto, 'n' | 'etiqueta' | 'rol' | 'actor' | 'modeloPedido' | 'lanzada'> & { tipo: 'lanzada' }
type Final = Pick<LineaCosto, 'n' | 'terminada' | 'modeloEfectivo' | 'apiKeySource' | 'segundos' | 'tokens' | 'costoListaUsd' | 'codigo' | 'error' | 'limite' | 'utilizacion' | 'estadoLimite'> & { tipo: 'terminada' }

export class Presupuesto {
  private alto: Detenido | null = null
  constructor(readonly archivo: string, readonly tope: number, private readonly ahora: () => Date = () => new Date()) {}

  static de(casa: Pick<ConfigCasa, 'presupuesto'>, dirPartidas: string): Presupuesto {
    return new Presupuesto(join(dirPartidas, casa.presupuesto.registro), casa.presupuesto.llamadas)
  }

  private crudas(): (Lanzamiento | Final)[] {
    if (!existsSync(this.archivo)) return []
    return readFileSync(this.archivo, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l) as Lanzamiento | Final)
  }
  /** Una línea por llamada lanzada, con su final si llegó. */
  lineas(): LineaCosto[] {
    const fin = new Map<number, Final>()
    const out: LineaCosto[] = []
    const crudas = this.crudas()
    for (const c of crudas) if (c.tipo === 'terminada') fin.set(c.n, c)
    for (const c of crudas) if (c.tipo === 'lanzada') {
      const f = fin.get(c.n)
      out.push({ n: c.n, etiqueta: c.etiqueta, rol: c.rol, actor: c.actor, modeloPedido: c.modeloPedido, lanzada: c.lanzada, terminada: f?.terminada ?? null, modeloEfectivo: f?.modeloEfectivo ?? null, apiKeySource: f?.apiKeySource ?? null, segundos: f?.segundos ?? null, tokens: f?.tokens ?? null, costoListaUsd: f?.costoListaUsd ?? null, codigo: f?.codigo ?? null, error: f?.error ?? null, limite: f?.limite ?? null, utilizacion: f?.utilizacion ?? null, estadoLimite: f?.estadoLimite ?? null })
    }
    return out
  }
  usadas(): number { return this.crudas().filter(c => c.tipo === 'lanzada').length }
  restantes(): number { return Math.max(0, this.tope - this.usadas()) }
  detenido(): Detenido | null { return this.alto }

  /** Antes de lanzar: si ya se detuvo o no queda cupo, se niega; si no, anota el lanzamiento y devuelve su número. */
  reservar(o: Pick<LineaCosto, 'etiqueta' | 'rol' | 'actor' | 'modeloPedido'>): number {
    if (this.alto) throw this.alto
    const usadas = this.usadas()
    if (usadas >= this.tope) {
      this.alto = new Detenido('presupuesto', `Tope de ${this.tope} llamadas alcanzado (${usadas} lanzadas en ${this.archivo}): no se lanza «${o.etiqueta}». Subir el tope es decisión del dueño del presupuesto; luego se reanuda con --corrida.`)
      throw this.alto
    }
    mkdirSync(dirname(this.archivo), { recursive: true })
    const l: Lanzamiento = { tipo: 'lanzada', n: usadas + 1, ...o, lanzada: this.ahora().toISOString() }
    appendFileSync(this.archivo, JSON.stringify(l) + '\n')
    return l.n
  }

  terminar(n: number, f: Omit<Final, 'tipo' | 'n' | 'terminada'>, etiqueta = `#${n}`): void {
    const l: Final = { tipo: 'terminada', n, terminada: this.ahora().toISOString(), ...f }
    appendFileSync(this.archivo, JSON.stringify(l) + '\n')
    if (f.limite) this.detener('limite', `Aviso de límite de uso de la suscripción en «${etiqueta}»: ${f.limite}. El motor se detuvo; hay que reportarlo antes de seguir.`)
  }

  detener(motivo: Detenido['motivo'], mensaje: string) { if (!this.alto) this.alto = new Detenido(motivo, mensaje) }

  resumen() {
    const ls = this.lineas()
    const contar = (f: (l: LineaCosto) => string | null) => ls.reduce<Record<string, number>>((a, l) => { const k = f(l) ?? '—'; a[k] = (a[k] ?? 0) + 1; return a }, {})
    return {
      usadas: ls.length, tope: this.tope, restantes: Math.max(0, this.tope - ls.length), registro: this.archivo,
      porRol: contar(l => l.rol), porModelo: contar(l => l.modeloEfectivo ?? l.modeloPedido), conError: ls.filter(l => l.error).length,
      sinTerminar: ls.filter(l => !l.terminada).length, limites: ls.filter(l => l.limite).map(l => `${l.etiqueta}: ${l.limite}`),
      utilizacion: ls.filter(l => typeof l.utilizacion === 'number').at(-1)?.utilizacion ?? null, avisosLimite: ls.filter(l => l.estadoLimite === 'allowed_warning').length,
      costoListaUsd: Math.round(ls.reduce((s, l) => s + (l.costoListaUsd ?? 0), 0) * 100) / 100,
      segundos: Math.round(ls.reduce((s, l) => s + (l.segundos ?? 0), 0)),
    }
  }
}

/** Envuelve un lanzador: reserva (y anota) antes de lanzar, completa la línea después (también si falla) y detiene
 *  ante un aviso de límite. */
export function conPresupuesto(lanzar: Lanzador, p: Presupuesto): Lanzador {
  return async (argv, entrada, o) => {
    const etiqueta = o.etiqueta ?? '(sin etiqueta)'
    const i = argv.indexOf('--model')
    const n = p.reservar({ etiqueta, rol: o.rol ?? null, actor: o.actor ?? null, modeloPedido: i >= 0 ? argv[i + 1] : null })
    const t0 = Date.now()
    const seg = () => Math.round((Date.now() - t0) / 100) / 10
    let r: Awaited<ReturnType<Lanzador>>
    try { r = await lanzar(argv, entrada, o) } catch (e) {
      p.terminar(n, { modeloEfectivo: null, apiKeySource: null, segundos: seg(), tokens: 0, costoListaUsd: null, codigo: null, error: String((e as Error).message ?? e).slice(0, 300), limite: null }, etiqueta)
      throw e
    }
    const s = leerStream(r.lineas)
    p.terminar(n, {
      modeloEfectivo: s.modeloEfectivo, apiKeySource: s.apiKeySource, segundos: seg(), tokens: s.tokens, costoListaUsd: s.costoListaUsd,
      codigo: r.codigo, error: s.error ?? (r.codigo !== 0 ? `código ${r.codigo}` : null), limite: s.limite, utilizacion: s.utilizacion, estadoLimite: s.estadoLimite,
    }, etiqueta)
    return r
  }
}

/** Como Promise.all, pero espera a que TODO termine antes de fallar: si el presupuesto detiene la corrida, las llamadas
 *  en vuelo terminan dentro del motor (y se anotan) en vez de quedar huérfanas. */
export async function todos<T>(ps: Promise<T>[]): Promise<T[]> {
  const r = await Promise.allSettled(ps)
  const mal = r.find((x): x is PromiseRejectedResult => x.status === 'rejected')
  if (mal) throw mal.reason
  return r.map(x => (x as PromiseFulfilledResult<T>).value)
}

/** Llamadas que pide una corrida v2 sin reintentos: partidas × turnos × (2 por jugador + 2 del árbitro). */
export const estimarV2 = (partidas: number, turnos: number, jugadores: number) => partidas * turnos * (2 * jugadores + 2)
/** Llamadas de una corrida v1 sin reintentos. */
export const estimarV1 = (tipo: 'simulacion' | 'directo', n: number, turnos: number, jugadores: number) => tipo === 'directo' ? n : n * turnos * (2 * jugadores + 1)
