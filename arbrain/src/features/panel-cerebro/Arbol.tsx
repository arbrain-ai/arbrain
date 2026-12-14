'use client'
/**
 * El árbol del conocimiento, afuera, envolviendo el sistema (la clase del miércoles 25 nov, láminas 11 a 13): la realidad
 * abajo con sus raíces, el tronco de la filosofía («la madre de todas») y cinco ramas, una por pregunta, que abrazan el
 * negocio por fuera hasta las esquinas y la cima. De cada rama cuelgan sus frutos: lo que el dueño estudia hoy, en oro (y,
 * de cerca, con savia que sube); lo que guarda su cerebro artificial, tenue; el resto del mapa, apenas un contorno; lo
 * podado, punteado. Editable en `user/campos-del-conocimiento.json`. Cada rama abre los libros de su estante.
 */
import { useMemo } from 'react'
import { acomodarFrutos, ARBOL, cajaRama, estadoTronco, frutosDeRama, LUGAR_RAMA, MUNDO, trazoRama, type Rama } from './modelo'
import { usePanel, useVivo } from './contexto'
import c from './panel.module.css'

const X0 = -MUNDO.w / 2, Y0 = -MUNDO.h / 2

export function Arbol() {
  const { datos } = usePanel()
  const r = datos.r
  const arbol = r?.arbol
  const campos = useMemo(() => r?.campos ?? [], [r])
  const tronco = estadoTronco(campos, arbol?.tronco)
  const h = { x: 0, y: ARBOL.horquilla }
  const raices = [-1, 1].flatMap(s => [
    `M 0 ${ARBOL.suelo} C ${s * 40} ${ARBOL.suelo + 30}, ${s * 150} ${ARBOL.suelo + 34}, ${s * 250} ${ARBOL.suelo + 40}`,
    `M 0 ${ARBOL.suelo} C ${s * 30} ${ARBOL.suelo + 40}, ${s * 90} ${ARBOL.suelo + 70}, ${s * 150} ${ARBOL.suelo + 92}`,
    `M 0 ${ARBOL.suelo} C ${s * 10} ${ARBOL.suelo + 40}, ${s * 26} ${ARBOL.suelo + 70}, ${s * 46} ${ARBOL.suelo + 104}`,
  ])
  return <svg className={c.arbol} width={MUNDO.w} height={MUNDO.h} viewBox={`${X0} ${Y0} ${MUNDO.w} ${MUNDO.h}`} data-testid="arbol">
    <defs>
      <linearGradient id="pc-suelo" x1="-700" x2="700" y1="0" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#8c27f1" stopOpacity="0" /><stop offset="0.3" stopColor="#8c27f1" stopOpacity="0.45" />
        <stop offset="0.7" stopColor="#8c27f1" stopOpacity="0.45" /><stop offset="1" stopColor="#8c27f1" stopOpacity="0" />
      </linearGradient>
      <linearGradient id="pc-tronco" x1="0" x2="0" y1={ARBOL.suelo} y2={h.y} gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#9a5a12" /><stop offset="1" stopColor="#ff9101" />
      </linearGradient>
      {(arbol?.ramas ?? []).map(rama => {
        const l = LUGAR_RAMA[rama.n]
        return l && <linearGradient key={rama.n} id={`pc-rama-${rama.n}`} gradientUnits="userSpaceOnUse" x1={h.x} y1={h.y} x2={l.espina.x} y2={l.espina.y}>
          {rama.n === 3
            // La 3 sube por el eje: se ve al salir del tronco y arriba, sobre las ondas; por el centro no cruza texto.
            ? <><stop offset="0" stopColor="#ff9101" stopOpacity="0.62" /><stop offset="0.06" stopColor="#c47a1a" stopOpacity="0" />
              <stop offset="0.88" stopColor="#c47a1a" stopOpacity="0" /><stop offset="0.95" stopColor="#ff9101" stopOpacity="0.6" /><stop offset="1" stopColor="#ff9101" stopOpacity="0.85" /></>
            : <><stop offset="0" stopColor="#ff9101" stopOpacity="0.62" /><stop offset="0.16" stopColor="#c47a1a" stopOpacity="0.2" />
              <stop offset="0.55" stopColor="#c47a1a" stopOpacity="0.09" /><stop offset="0.84" stopColor="#ff9101" stopOpacity="0.38" /><stop offset="1" stopColor="#ff9101" stopOpacity="0.85" /></>}
        </linearGradient>
      })}
    </defs>
    {/* La realidad: el suelo y las raíces. */}
    <line x1={-700} x2={700} y1={ARBOL.suelo} y2={ARBOL.suelo} className={c.suelo} stroke="url(#pc-suelo)" />
    {raices.map((d, i) => <path key={i} d={d} className={c.raiz} />)}
    <text x={170} y={ARBOL.suelo + 72} className={c.sueloRotulo}>{arbol?.suelo ?? 'La realidad'}</text>
    {/* El tronco: la filosofía. */}
    <path d={`M -15 ${ARBOL.suelo} C -10 ${ARBOL.suelo - 90}, -9 ${h.y + 60}, -5 ${h.y} L 5 ${h.y} C 9 ${h.y + 60}, 10 ${ARBOL.suelo - 90}, 15 ${ARBOL.suelo} Z`}
      fill="url(#pc-tronco)" opacity={tronco === 'podado' ? 0.4 : 0.9} />
    <text x={34} y={ARBOL.suelo - 70} className={c.troncoNombre}>{arbol?.tronco ?? 'Filosofía'}</text>
    {arbol?.troncoGlosa && <text x={34} y={ARBOL.suelo - 40} className={c.troncoGlosa}>{arbol.troncoGlosa}</text>}
    {(arbol?.ramas ?? []).map(rama => <RamaArbol key={rama.n} rama={rama} />)}
    {!arbol && <text x={0} y={ARBOL.suelo + 40} textAnchor="middle" className={c.troncoGlosa}>{r ? 'Falta «arbol» en campos-del-conocimiento.json' : ''}</text>}
  </svg>
}

function RamaArbol({ rama }: { rama: Rama }) {
  const { datos, hondo, setFicha } = usePanel()
  const r = datos.r
  const frutos = useMemo(() => frutosDeRama(rama, r?.campos ?? [], r?.arbol?.tronco), [rama, r])
  const puestos = useMemo(() => acomodarFrutos(rama.n, frutos), [rama.n, frutos])
  const l = LUGAR_RAMA[rama.n]
  const vivo = useVivo(cajaRama(rama.n, frutos.length))
  if (!l) return null
  const d = trazoRama(rama.n)
  const estudia = puestos.filter(p => p.f.estado === 'estudia')
  const abrir = () => hondo({ tipo: 'estante', rama: rama.n })
  const col = l.dir === 'col'
  const lx = l.ancla === 'start' ? 1 : -1
  const ultimo = puestos.length ? puestos[puestos.length - 1].y : l.espina.y
  return <g data-testid={`rama-${rama.n}`}>
    <path d={d} className={c.rama} stroke={`url(#pc-rama-${rama.n})`} strokeWidth={rama.n === 3 ? 6 : 7} />
    {/* La savia: de cerca, sube del tronco a lo que estudias. */}
    {vivo && estudia.length > 0 && [0, 1, 2].map(k => <circle key={k} r={7} className={c.savia} opacity="0">
      <animateMotion dur="5.6s" begin={`${-(k * 1.87).toFixed(2)}s`} repeatCount="indefinite" path={d} keyPoints="0.55;1" keyTimes="0;1" calcMode="linear" />
      <animate attributeName="opacity" dur="5.6s" begin={`${-(k * 1.87).toFixed(2)}s`} repeatCount="indefinite" values="0;0.95;0.95;0" keyTimes="0;0.15;0.85;1" />
    </circle>)}
    {col ? <line x1={l.espina.x} x2={l.espina.x} y1={l.espina.y - 22} y2={ultimo + 10} className={c.espina} />
      : puestos.map(p => <path key={p.f.id} d={`M 0 ${l.espina.y + 62} Q ${p.x * 0.4} ${l.espina.y + 52}, ${p.x} ${p.y + 11}`} fill="none" className={c.espina} strokeOpacity={p.f.estado === 'estudia' ? 0.9 : 0.4} />)}
    <g className={`${c.ramaCabeza} nopan`} role="button" tabIndex={0} aria-label={`${rama.n} · ${rama.disciplina}: ${rama.pregunta}. Abre los libros de su estante`}
      onClick={abrir} onKeyDown={e => { if (e.key === 'Enter') abrir() }}>
      {col ? <>
        <text x={l.titulo.x} y={l.titulo.y} textAnchor={l.ancla} className={c.ramaDisciplina}>{rama.n} · {rama.disciplina}</text>
        <text x={l.titulo.x} y={l.titulo.y + 36} textAnchor={l.ancla} className={c.ramaPregunta}>{rama.pregunta}</text>
      </> : <text x={l.titulo.x} y={l.titulo.y} textAnchor="middle">
        <tspan className={c.ramaDisciplina}>{rama.n} · {rama.disciplina}</tspan><tspan dx={18} className={c.ramaPregunta}>{rama.pregunta}</tspan>
      </text>}
    </g>
    {puestos.map(p => {
      const rr = p.f.estado === 'estudia' ? 11 : p.f.estado === 'en-levy' ? 8 : 6
      const dx = col ? lx * (rr + 14) : rr + 10
      return <g key={p.f.id} className={`${c.fruto} nopan`} data-estado={p.f.estado} data-testid={`fruto-${p.f.id}`} role="button" tabIndex={0}
        aria-label={`${p.f.nombre}: ${p.f.estado === 'estudia' ? 'lo estudias' : p.f.estado === 'en-levy' ? 'lo guarda tu cerebro artificial' : p.f.estado === 'podado' ? 'podado por ahora' : 'del mapa'}. Abre su estante`}
        onMouseEnter={e => setFicha({ fruto: p.f, x: e.clientX, y: e.clientY })} onMouseLeave={() => setFicha(null)} onClick={abrir} onKeyDown={e => { if (e.key === 'Enter') abrir() }}>
        {p.f.estado === 'estudia' && <circle cx={p.x} cy={p.y} r={rr * 2.4} className={c.frutoHalo}>
          {vivo && <animate attributeName="r" dur="3.6s" repeatCount="indefinite" values={`${rr * 2};${rr * 2.9};${rr * 2}`} />}
        </circle>}
        <circle cx={p.x} cy={p.y} r={rr} className={c.frutoPunto} />
        <text x={p.x + dx} y={p.y} dominantBaseline="central" textAnchor={col ? l.ancla : 'start'} className={c.frutoNombre} fontSize={p.tam}>{p.f.nombre}</text>
      </g>
    })}
  </g>
}
