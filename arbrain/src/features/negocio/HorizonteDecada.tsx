import { useId, useState } from 'react'
import type { Decada } from './decada-servidor'
import { fechaCorta } from './decada'
import d from './decada.module.css'

// Un perfil de relieve por plano. Las distancias son ilustrativas, no una serie de BI.
const paradas = [[125, 305], [375, 265], [625, 218], [875, 143]]
const ruta = 'M125 305 Q250 306 375 265 T625 218 Q742 211 875 143'

function ladera(n: number) {
  const puntos: number[] = []
  for (let i = 0; i <= 500; i++) {
    const x = i * 2
    const relieve = (k: number) => Math.sin(x / k + n * 33)
    const cresta = Math.abs(relieve(85) + relieve(33) * .42 + relieve(9) * .18 + relieve(3) * .08 + relieve(1.1) * .035)
    const fondo = 175 + 42 * n + 95 * (1 - x / 1000)
    puntos.push(Math.round(fondo - cresta * (34 - 3 * n)))
  }
  return 'M' + puntos.map((y, i) => i * 2 + ' ' + y).join('L') + 'V380H0Z'
}
const planos = ['#786594', '#5a4a78', '#40375e', '#312b4c', '#211e38', '#161528'].map((color, i) => ({ color, path: ladera(i) }))

function Paisaje({ indice }: { indice: number }) {
  const uid = useId()
  const [x, y] = paradas[indice]
  return <div className={d.relieve}><svg className={d.paisaje} viewBox="0 0 1000 380" preserveAspectRatio="none" aria-hidden>
    <defs>
      <linearGradient id={uid + 'sky'} x2="0" y2="1">
        <stop stopColor="#17152e" /><stop offset=".59" stopColor="#554673" /><stop offset="1" stopColor="#af8181" />
      </linearGradient>
      <radialGradient id={uid + 'light'}>
        <stop stopColor="#ffe4ad" /><stop offset=".16" stopColor="#faac76" stopOpacity=".8" />
        <stop offset=".56" stopColor="#e38d78" stopOpacity=".25" /><stop offset="1" stopColor="#dc847e" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={uid + 'shade'}>
        <stop stopColor="#141224" stopOpacity=".98" /><stop offset=".37" stopColor="#17132a" stopOpacity=".86" />
        <stop offset=".7" stopColor="#181327" stopOpacity=".04" />
      </linearGradient>
    </defs>
    <rect width="1000" height="380" fill={'url(#' + uid + 'sky)'} />
  </svg>
  <svg className={d.sol} viewBox="551 -99 520 520" aria-hidden>
    <circle cx="811" cy="161" r="260" fill={'url(#' + uid + 'light)'} />
    {[68, 89, 115, 146, 182, 223].map(r => <circle key={r} cx="811" cy="161" r={r} stroke="#ffedc4" strokeOpacity=".19" strokeDasharray={r === 115 ? '2 4' : undefined} fill="none" />)}
    <circle cx="811" cy="161" r="49" fill="#ffe6b5" />
  </svg>
  <svg className={d.paisaje} viewBox="0 0 1000 380" preserveAspectRatio="none" aria-hidden>
    {planos.map(({ color, path }) => <path key={color} d={path} fill={color} stroke="#e0bad6" strokeWidth=".55" strokeOpacity=".48" />)}
    <rect width="1000" height="380" fill={'url(#' + uid + 'shade)'} />
    {paradas.map(([cx, cy]) => <path key={cx} d={`M${cx} ${cy} V380`} stroke="#fff0db" strokeOpacity=".4" strokeDasharray="3 5" />)}
    <path d={ruta} stroke="#19162c" opacity=".45" strokeWidth="3" fill="none" />
    <path d={ruta} stroke="#ffe1a8" strokeWidth="2" strokeDasharray="5 5" fill="none" />
    <circle className={d.faro} style={{ transform: `translate(${x}px, ${y}px)` }} r="46" fill={'url(#' + uid + 'light)'} />
  </svg></div>
}

export function HorizonteDecada({ propuesta }: Pick<Decada, 'propuesta'>) {
  const [indice, elegir] = useState(0)
  const [periodo, titulo, idea, pregunta] = propuesta.etapas[indice]
  return <section className={d.horizonte} aria-label="Horizonte propuesto">
    <div className={d.escena}>
      <Paisaje indice={indice} />
      <div className={d.etapa} aria-live="polite" aria-atomic="true">
        <span className={d.ceja}>Propuesta · {periodo}</span>
        <h2>{titulo}</h2>
        <p>{idea}</p>
        <p>{pregunta}</p>
      </div>
    </div>
    <div className={d.tramos} role="group" aria-label="Etapas propuestas">
      {propuesta.etapas.map(([anos, nombre], i) => <button key={anos} onClick={() => elegir(i)} aria-pressed={indice === i}>
        <i aria-hidden style={{ bottom: `calc(100% + ${(380 - paradas[i][1]) / 10} * var(--escala))` }} />
        <span>{anos}</span>{nombre}
      </button>)}
    </div>
    <small className={d.pieMapa}>Etapas propuestas el {fechaCorta(propuesta.fecha)} · Sin firmar</small>
  </section>
}
