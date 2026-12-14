/**
 * Frescura de cada superficie de Contenido (5 dic 2026). Daniel: «que nunca más vuelva a ser esto un museo… veo un dato
 * del 19 de noviembre». El vigilante (`arbrain/server/scripts/cuartel/frescura.py`, en cada pulso y en el juego) escribe
 * `store/cuartel/vistas/frescura.json` con el corte real de cada superficie, su rutina y su plazo. Aquí solo se dice:
 * la fecha de corte de la sección y, si se pasó de su plazo, un aviso visible. «Vencida» se recalcula con el reloj de
 * la pantalla (no se le cree al archivo), y si el propio vigilante dejó de correr, también se dice.
 * Puro (sin React ni node): lo usan la pantalla y las pruebas.
 */

export interface SuperficieFrescura {
  id: string; nombre: string; seccion: string; rutina: string | null; cada: string
  plazo_h: number | null; fuente: string | null; corte: string | null
}
export interface Frescura { esquema?: string; generado: string; superficies: SuperficieFrescura[] }

export interface CorteVisible { id: string; nombre: string; texto: string; vencida: boolean; aviso: string | null }

/** El vigilante corre con el pulso (cada 30 min): si su archivo tiene más de 2 h, el que se cayó es él. */
export const VIGIA_PLAZO_H = 2
const ZONA = 'America/Mexico_City'
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function dia(t: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t))
}

/** «hoy 09:08», «ayer 21:30», «29 nov». Hora de México. */
export function cuandoCorte(iso: string | null | undefined, ahora = Date.now()): string {
  const t = iso ? Date.parse(iso) : NaN
  if (Number.isNaN(t)) return 'sin fecha'
  const hora = new Intl.DateTimeFormat('es-MX', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(t))
  const d = dia(t)
  if (d === dia(ahora)) return `hoy ${hora}`
  if (d === dia(ahora - 864e5)) return `ayer ${hora}`
  const [, m, dd] = d.split('-').map(Number)
  return `${dd} ${MESES[m - 1]}`
}

const horas = (h: number) => (h < 1 ? 'menos de 1 h' : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} días`)

/** Las superficies de una sección, con su corte dicho y su aviso si se pasó de plazo. */
export function cortesDeSeccion(f: Frescura | null | undefined, seccion: string, ahora = Date.now()): { cortes: CorteVisible[]; vigia: string | null } {
  if (!f?.superficies?.length) return { cortes: [], vigia: 'Sin fecha de corte: el vigilante de frescura aún no corre en esta máquina.' }
  const gen = Date.parse(f.generado)
  const vigiaH = Number.isNaN(gen) ? Infinity : (ahora - gen) / 36e5
  const vigia = vigiaH > VIGIA_PLAZO_H ? `Las fechas de corte no se revisan desde hace ${Number.isFinite(vigiaH) ? horas(vigiaH) : 'mucho'}: el pulso del cuartel no está corriendo.` : null
  const cortes = f.superficies.filter(s => s.seccion === seccion).map(s => {
    if (s.plazo_h == null) return { id: s.id, nombre: s.nombre, texto: s.cada, vencida: false, aviso: null }
    const t = s.corte ? Date.parse(s.corte) : NaN
    const edadH = Number.isNaN(t) ? null : (ahora - t) / 36e5
    const vencida = edadH == null || edadH > s.plazo_h
    const texto = `corte ${cuandoCorte(s.corte, ahora)} · ${s.cada}`
    const aviso = !vencida ? null : edadH == null
      ? `«${s.nombre}» no tiene fecha de corte: no encontré su archivo (${s.fuente ?? 'sin fuente'}). Rutina: ${s.rutina ?? '—'}.`
      : `«${s.nombre}» se pasó de su plazo: su último corte es de hace ${horas(edadH)} y debía rehacerse ${s.cada}. Rutina: ${s.rutina ?? '—'}.`
    return { id: s.id, nombre: s.nombre, texto, vencida, aviso }
  })
  return { cortes, vigia }
}
