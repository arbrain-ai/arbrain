'use client'
import { useState } from 'react'
import { ChartNoAxesColumn, ChartSpline, Crosshair, RotateCcw } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { caravana, equilibrio, matriz, type Grafica } from '../lib/graficas'
import s from './grafica.module.css'

const numero = (n: number) => n.toLocaleString('es-MX', { maximumFractionDigits: 3 })
const porcentaje = (n: number) => numero(n * 100) + '%'

export function GraficaChat({ datos }: { datos: Grafica }) {
  return <section className={s.raiz} data-tts-exclude aria-label={datos.tipo === 'caravana' ? tr('Caravana') : datos.titulo}>
    {datos.tipo === 'caravana' ? <Caravana inicio={datos} /> : <Serie datos={datos} />}
  </section>
}

function Caravana({ inicio }: { inicio: Extract<Grafica, { tipo: 'caravana' }> }) {
  const [p, ruta] = useState(inicio.p), [q, emboscada] = useState(inicio.q)
  const { pago, piso, techo, primera, segunda } = caravana(p, q)
  const x = (n: number) => 38 + n * 420, y = (n: number) => 136 - 28 * n
  const tablas = Math.abs(techo - piso) < 1e-8
  return <div className={s.interior}>
    <div className={s.cabecera}>
      <div><small>{tr('Caravana · Minimax')}</small><h3>{tr('¿Qué paso proteges?')}</h3></div>
      <div className={s.cifra}><small>{tr('Pago esperado')}</small><strong aria-live="polite">{numero(pago)}</strong></div>
    </div>
    <div className={s.cuerpo}>
      <div>
        <svg viewBox="0 0 490 254" role="img" aria-label={tr('Pago de la vigía según su probabilidad de cuidar la izquierda. Las dos rectas se cruzan en 50%. El punto marca el pago esperado.')}>
          {[-3,-2,-1,0,1,2,3,4].map(n => <g key={n}>
            <path className={s.rejilla} d={'M38 ' + y(n) + 'h420'} strokeOpacity={n ? .14 : .5} />
            <text x={25} y={y(n)+5} textAnchor="end">{n}</text>
          </g>)}
          {[0,.25,.5,.75,1].map(n => <text key={n} x={x(n)} y={245} textAnchor="middle">{porcentaje(n)}</text>)}
          <path d="M38 164L248 122L458 220V222H38Z" fill="var(--brand-ink)" opacity=".1" />
          <path d="M38 164L458 80" className={s.linea} />
          <path d="M38 24L458 220" className={s.rival} strokeDasharray="8 5" />
          <path className={s.rejilla} d={'M'+x(p)+' 24V221'} strokeDasharray="3 4" />
          <path className={s.rejilla} strokeWidth={4} d={'M'+x(p)+' '+y(primera)+'V'+y(segunda)} opacity=".35" />
          <circle cx={x(.5)} cy={y(.5)} r={6} fill="var(--card)" stroke="currentColor" strokeWidth={2} />
          <circle cx={x(p)} cy={y(pago)} r={14} fill="var(--brand-ink)" opacity=".16" />
          <circle cx={x(p)} cy={y(pago)} r={7} fill="var(--brand-ink)" stroke="var(--card)" strokeWidth={2} />
        </svg>
        <div className={s.leyenda}><span>{tr('Cruza por la izquierda')}</span><span>{tr('Cruza por la derecha')}</span></div>
      </div>
      <div className={s.mandos}>
        <label><span>{tr('p · Vigía a la izquierda')}<b>{porcentaje(p)}</b></span>
          <input aria-label={tr('p · Vigía a la izquierda')} type="range" min={0} max={100} value={Math.round(p*100)} aria-valuetext={porcentaje(p)} onChange={e => ruta(+e.target.value/100)} /></label>
        <label><span>{tr('q · Caravana a la izquierda')}<b>{porcentaje(q)}</b></span>
          <input aria-label={tr('q · Caravana a la izquierda')} type="range" min={0} max={100} value={Math.round(q*100)} aria-valuetext={porcentaje(q)} onChange={e => emboscada(+e.target.value/100)} /></label>
        <table aria-label={tr('Puntos de la vigía según el paso que protege y la ruta de la caravana')}>
          <thead><tr><th>{tr('Vigía')}</th><th>{tr('Va izq.')}</th><th>{tr('Va der.')}</th></tr></thead>
          <tbody>{matriz.map((fila,i) => <tr key={i}><th>{tr(i ? 'Der.' : 'Izq.')}</th>{fila.map((n,j) =>
            <td key={j} style={{backgroundColor:'color-mix(in srgb, var(--brand-ink) '+ (5+30*(i?1-p:p)*(j?1-q:q)) +'%, transparent)'}}>{n}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </div>
    <div className={s.pista} aria-live="polite">
      {tablas ? tr('Ambos pasos dan la misma ganancia esperada. Nadie gana cambiando su mezcla por su cuenta.')
        : p === equilibrio.p ? tr('Con p al 50%, el pago se mantiene en 0.5. Mueve q para comprobarlo.')
        : tr(primera < segunda ? 'Si la caravana cruza por la izquierda, recibes el pago más bajo.' : 'Si la caravana cruza por la derecha, recibes el pago más bajo.')}
    </div>
    <div className={s.pie}>
      <div><b>{tablas ? tr('Equilibrio') : tr('Mínimo esperado')} · {numero(piso)}</b>
        <div>{tr('Mejor respuesta ante q')} · {numero(techo)}</div></div>
      <div className={s.botones}>
        <button onClick={() => { ruta(inicio.p); emboscada(inicio.q) }} aria-label={tr('Reiniciar')} title={tr('Reiniciar')}><RotateCcw size={16} /></button>
        <button onClick={() => { ruta(equilibrio.p); emboscada(equilibrio.q) }}><Crosshair size={16} />{tr('Equilibrio')}</button>
      </div>
    </div>
  </div>
}

function Serie({ datos }: { datos: Extract<Grafica, { tipo: 'grafica' }> }) {
  const { titulo, etiquetas, valores } = datos
  const [barras, forma] = useState(false)
  const [indice, elegir] = useState(valores.length - 1)
  const min = Math.min(0,...valores), max = Math.max(0,...valores)
  const corto = (nombre: string, maximo: number) => Array.from(nombre).length <= maximo
    ? nombre : Array.from(nombre).slice(0,maximo-1).join('')+'…'
  const paso = 440 / valores.length, x = (i: number) => 30 + (i + .5)*paso
  const y = (n: number) => 190 - (n-min)/(max-min || 1)*160
  return <div className={s.interior}>
    <div className={s.cabecera}><h3>{titulo}</h3><div className={s.botones}>
      <button aria-label={tr('Línea')} aria-pressed={!barras} onClick={() => forma(false)}><ChartSpline size={18} /></button>
      <button aria-label={tr('Barras')} aria-pressed={barras} onClick={() => forma(true)}><ChartNoAxesColumn size={18} /></button>
    </div></div>
    <div className={s.cifra} aria-live="polite">{etiquetas[indice]} · <strong>{numero(valores[indice])}</strong></div>
    <svg viewBox="0 0 500 218" role="img" aria-label={titulo}>
      <path className={s.rejilla} d={'M30 '+y(0)+'H470'} opacity=".5" />
      {!barras && <polyline points={valores.map((v,i) => [x(i),y(v)].join(',')).join(' ')} className={s.linea} />}
      {valores.map((v,i) => <g key={i} cursor="pointer" onClick={() => elegir(i)}>
        {barras ? <rect x={x(i)-paso*.36} y={Math.min(y(v),y(0))} width={paso*.72} height={Math.abs(y(v)-y(0))} rx={3} fill="var(--brand-ink)" opacity={indice === i ? 1 : .45} />
          : <circle cx={x(i)} cy={y(v)} r={i === indice ? 7 : Math.min(4,paso/3)} fill="var(--brand-ink)" />}
        <rect x={x(i)-paso/2} y={0} width={paso} height={218} fill="transparent" />
      </g>)}
      {etiquetas.length <= 6 ? etiquetas.map((nombre,i) =>
        <text key={i} x={x(i)} y={211} textAnchor="middle">{corto(nombre,Math.floor(paso/12))}</text>
      ) : <>
        <text x={30} y={211}>{corto(etiquetas[0],15)}</text>
        <text x={470} y={211} textAnchor="end">{corto(etiquetas[etiquetas.length-1],15)}</text>
      </>}
    </svg>
    <input aria-label={tr('Dato')} type="range" min={0} max={valores.length-1} value={indice}
      aria-valuetext={etiquetas[indice] + ' · ' + numero(valores[indice])} onChange={e => elegir(+e.target.value)} />
    <details><summary>{tr('Ver datos')}</summary><table><tbody>{valores.map((v,i) =>
      <tr key={i}><th>{etiquetas[i]}</th><td>{v}</td></tr>)}</tbody></table></details>
  </div>
}
