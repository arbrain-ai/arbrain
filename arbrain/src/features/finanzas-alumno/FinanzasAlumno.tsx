'use client'
/**
 * Finanzas del alumno (26 nov 2026): lo único que hace es subir sus estados de cuenta cada mes; su Levy cierra el mes y
 * esta sección se lo muestra como un espejo: lo que entró, lo que salió y el espacio (entró − salió), mes a mes.
 * Sin impuestos, sin «te queda», sin juicio del monto. Los números salen de sus archivos (modelo.ts); lo que no está,
 * «sin dato».
 *
 *  · Arriba, el último mes cerrado en tres cifras y cómo se movió el espacio contra el anterior.
 *  · Subir estados (botón o arrastrar) a su cerebro, y «Ciérralo con Levy» manda el pedido al chat.
 *  · El recordatorio del día 1 (la rutina «De Arbrain», nace en pausa): se activa aquí con un clic.
 *  · En el panel: la gráfica de entró y salió por mes y cada mes con sus renglones y su decisión.
 */
import { useCallback, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, BellRing, ChevronDown, FileText, MessageSquareText, Upload } from 'lucide-react'
import { releer, useFuente } from '@/features/cabina/datos'
import { pedirALevy } from '@/features/cabina/documento/enviar'
import { localeIntl, tr, trMarca, trn } from '@/shared/i18n'
import {
  cambioEspacio, EXTENSIONES_ESTADO, formatoMonto, ID_RUTINA_FINANZAS, nombreMes, URL_MIS_FINANZAS, URL_SUBIR_ESTADO,
  type MesFinanzas, type RespuestaFinanzas,
} from './modelo'
import f from './finanzas-alumno.module.css'

export const PEDIDO_CERRAR_MES = trMarca('Levy, cierra mi mes de dinero con los estados de cuenta que subí a Finanzas: lo que entró, lo que salió y el espacio. Una pregunta a la vez.')

const ACEPTA = EXTENSIONES_ESTADO.map(e => `.${e}`).join(',')
const fecha = (ms: number) => new Date(ms).toLocaleDateString(localeIntl(), { day: 'numeric', month: 'short' })
const fechaLarga = (seg: number) => new Date(seg * 1000).toLocaleDateString(localeIntl(), { weekday: 'long', day: 'numeric', month: 'long' })
const mayus = (t: string) => (t ? t[0].toLocaleUpperCase() + t.slice(1) : t)

type Subida = { estado: 'subiendo' } | { estado: 'listo'; nombres: string[] } | { estado: 'error'; mensaje: string } | null

export function FinanzasAlumno({ grande }: { grande?: boolean }) {
  const { data, error } = useFuente<RespuestaFinanzas>(URL_MIS_FINANZAS)
  return <CuerpoFinanzas data={data} error={error} grande={grande} />
}

/** La sección con sus datos ya leídos (la usan la vista, el banco `finanzas-lab` y las pruebas). */
export function CuerpoFinanzas({ data, error, grande }: { data?: RespuestaFinanzas; error?: string; grande?: boolean }) {
  const [subida, setSubida] = useState<Subida>(null)
  const [encima, setEncima] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const subir = useCallback(async (archivos: File[]) => {
    if (!archivos.length) return
    setSubida({ estado: 'subiendo' })
    const form = new FormData()
    for (const a of archivos.slice(0, 5)) form.append('file', a)
    try {
      const r = await fetch(URL_SUBIR_ESTADO, { method: 'POST', body: form })
      const j = await r.json().catch(() => ({})) as { guardados?: string[]; error?: string }
      if (!r.ok) setSubida({ estado: 'error', mensaje: j.error ?? tr('No se pudo subir. Vuelve a intentarlo.') })
      else setSubida({ estado: 'listo', nombres: j.guardados ?? [] })
    } catch {
      setSubida({ estado: 'error', mensaje: tr('Tu Arbrain no respondió. Vuelve a intentarlo.') })
    }
    void releer(URL_MIS_FINANZAS)
  }, [])

  const soltar = (e: DragEvent) => { e.preventDefault(); setEncima(false); void subir([...e.dataTransfer.files]) }

  const meses = data?.meses ?? []
  const ultimo = meses[0] ?? null
  const estado = !data && !error ? 'leyendo' : error && !data ? 'error' : meses.length ? 'lista' : 'vacia'

  return <div className={`${f.raiz} ${grande ? f.grande : ''}`} data-testid="finanzas-alumno" data-estado={estado}>
    <header className={f.cabeza}>
      <p className={f.ceja}>{tr('Finanzas')}{ultimo ? <> · <b>{nombreMes(ultimo.mes)}</b></> : null}</p>
      <h2 className={f.titulo}>{tr('Tu dinero, mes a mes')}</h2>
      <p className={f.bajada}>{tr('Lo único que haces es subir tus estados de cuenta cada mes. Levy cierra el mes: lo que entró, lo que salió y el espacio entre los dos.')}</p>
    </header>

    {estado === 'error' && <p className={f.aviso} role="alert">{error}</p>}
    {estado === 'leyendo' && <p className={f.aviso}>{tr('Leyendo tus finanzas…')}</p>}

    {ultimo && <UltimoMes mes={ultimo} cambio={cambioEspacio(meses, 0)} anterior={meses[1] ?? null} />}

    {(estado === 'vacia' || estado === 'lista') && <section
      className={f.subir} data-encima={encima || undefined}
      onDragOver={e => { e.preventDefault(); setEncima(true) }} onDragLeave={() => setEncima(false)} onDrop={soltar}
    >
      <div className={f.subirTexto}>
        <b>{meses.length ? tr('Sube los estados de este mes') : tr('Empieza con los estados de tu último mes completo')}</b>
        <small>{tr('Banco y tarjeta, en PDF o CSV. Se guardan en tu cerebro, solo en esta computadora. También puedes pasárselos a Levy en el chat.')}</small>
      </div>
      <div className={f.subirAcciones}>
        <input ref={input} type="file" accept={ACEPTA} multiple hidden data-testid="finanzas-archivo"
          onChange={e => { void subir([...(e.target.files ?? [])]); e.target.value = '' }} />
        <button type="button" className={f.primario} onClick={() => input.current?.click()} disabled={subida?.estado === 'subiendo'}>
          <Upload size={15} aria-hidden />{subida?.estado === 'subiendo' ? tr('Subiendo…') : tr('Subir estados de cuenta')}
        </button>
        <button type="button" className={f.secundario} onClick={() => pedirALevy(tr(PEDIDO_CERRAR_MES))}>
          <MessageSquareText size={15} aria-hidden />{tr('Ciérralo con Levy')}
        </button>
      </div>
      {subida?.estado === 'listo' && <p className={f.listo} role="status">{trn(subida.nombres.length, 'Listo: quedó {nombres}. Ahora dile a Levy que cierre el mes.', 'Listo: quedaron {nombres}. Ahora dile a Levy que cierre el mes.', { nombres: subida.nombres.join(', ') })}</p>}
      {subida?.estado === 'error' && <p className={f.fallo} role="alert">{subida.mensaje}</p>}
      {!!data?.estados.length && <ul className={f.estados} aria-label={tr('Estados subidos')}>
        {data.estados.slice(0, grande ? 6 : 3).map(e => <li key={e.nombre}><FileText size={13} aria-hidden /><span>{e.nombre}</span><small>{fecha(e.subido)}</small></li>)}
        {data.estados.length > (grande ? 6 : 3) && <li className={f.mas}>{tr('y {n} más', { n: data.estados.length - (grande ? 6 : 3) })}</li>}
      </ul>}
    </section>}

    {data && <Recordatorio rutina={data.rutina} />}

    {grande && meses.length > 1 && <Grafica meses={meses} />}
    {grande && meses.length > 0 && <ul className={f.meses} aria-label={tr('Tus meses')}>
      {meses.map((m, i) => <FilaMes key={m.mes} mes={m} cambio={cambioEspacio(meses, i)} abierta={i === 0} />)}
    </ul>}
  </div>
}

function UltimoMes({ mes, cambio, anterior }: { mes: MesFinanzas; cambio: number | null; anterior: MesFinanzas | null }) {
  return <section className={f.cifras} aria-label={tr('El último mes cerrado')}>
    <Cifra etiqueta={tr('Entró')} valor={formatoMonto(mes.entro, mes.moneda)} tono="entro" vacio={mes.entro === null} />
    <Cifra etiqueta={tr('Salió')} valor={formatoMonto(mes.salio, mes.moneda)} tono="salio" vacio={mes.salio === null} />
    <Cifra etiqueta={tr('El espacio')} valor={formatoMonto(mes.espacio, mes.moneda)} tono="espacio" vacio={mes.espacio === null}
      nota={cambio !== null && anterior ? <span className={f.cambio} data-sube={cambio >= 0 || undefined}>
        {cambio >= 0 ? <ArrowUpRight size={13} aria-hidden /> : <ArrowDownRight size={13} aria-hidden />}
        {tr('{monto} contra {mes}', { monto: formatoMonto(Math.abs(cambio), mes.moneda), mes: nombreMes(anterior.mes) })}
      </span> : null} />
    {mes.origen === 'anterior' && <p className={f.origen}>{tr('Este cierre viene de la carpeta de antes; Levy lo trae a la nueva en el próximo cierre.')}</p>}
  </section>
}

function Cifra({ etiqueta, valor, tono, vacio, nota }: { etiqueta: string; valor: string; tono: 'entro' | 'salio' | 'espacio'; vacio: boolean; nota?: ReactNode }) {
  return <div className={f.cifra} data-tono={tono} data-sin-dato={vacio || undefined}>
    <small>{etiqueta}</small>
    <strong>{valor}</strong>
    {nota}
  </div>
}

function Recordatorio({ rutina }: { rutina: RespuestaFinanzas['rutina'] }) {
  const [paso, setPaso] = useState<'listo' | 'activando' | 'error' | null>(null)
  if (!rutina) return null
  const activar = async () => {
    setPaso('activando')
    try {
      const r = await fetch(`/api/rutinas/${ID_RUTINA_FINANZAS}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'reanudar' }) })
      setPaso(r.ok ? 'listo' : 'error')
    } catch { setPaso('error') }
    void releer(URL_MIS_FINANZAS)
  }
  const activa = rutina.activa || paso === 'listo'
  return <section className={f.recordatorio} data-activa={activa || undefined}>
    <BellRing size={16} aria-hidden />
    <div>
      <b>{tr('El día 1, Levy te pide tus estados')}</b>
      <small>{!rutina.existe ? tr('Borraste la rutina «Tus finanzas del mes». Si la quieres de vuelta, pídesela a Levy.')
        : activa ? (rutina.proxima ? tr('Encendida. La próxima: {dia}.', { dia: fechaLarga(rutina.proxima) }) : tr('Encendida.'))
        : tr('Cierra el mes y compara tu espacio con el anterior. Corre con tu computadora encendida y tu llave.')}</small>
      {paso === 'error' && <small className={f.fallo}>{tr('No se pudo encender. Ábrela en Taller › Rutinas.')}</small>}
    </div>
    {rutina.existe && !activa && <button type="button" className={f.secundario} onClick={activar} disabled={paso === 'activando'}>{paso === 'activando' ? tr('Encendiendo…') : tr('Encender')}</button>}
  </section>
}

/** Entró y salió por mes (hasta 12, del más viejo al más nuevo): dos barras por mes y el espacio escrito debajo. */
function Grafica({ meses }: { meses: MesFinanzas[] }) {
  const serie = meses.slice(0, 12).reverse()
  const tope = Math.max(1, ...serie.flatMap(m => [m.entro ?? 0, m.salio ?? 0]))
  const alto = (n: number | null) => (n === null ? 0 : Math.max(2, Math.round((Math.max(0, n) / tope) * 100)))
  return <section className={f.grafica} aria-label={tr('Entró y salió por mes')}>
    <div className={f.leyenda}><span data-tono="entro">{tr('Entró')}</span><span data-tono="salio">{tr('Salió')}</span></div>
    <ol className={f.barras}>
      {serie.map(m => <li key={m.mes} title={`${nombreMes(m.mes)}: ${tr('entró')} ${formatoMonto(m.entro, m.moneda)} · ${tr('salió')} ${formatoMonto(m.salio, m.moneda)}`}>
        <div className={f.par}>
          <i data-tono="entro" data-sin-dato={m.entro === null || undefined} style={{ height: `${alto(m.entro)}%` }} />
          <i data-tono="salio" data-sin-dato={m.salio === null || undefined} style={{ height: `${alto(m.salio)}%` }} />
        </div>
        <span className={f.mesCorto}>{new Date(`${m.mes}-15T12:00:00Z`).toLocaleDateString(localeIntl(), { month: 'short', timeZone: 'UTC' })}</span>
        <small className={f.espacioCorto} data-negativo={(m.espacio ?? 0) < 0 || undefined}>{m.espacio === null ? '—' : formatoMonto(m.espacio)}</small>
      </li>)}
    </ol>
  </section>
}

function FilaMes({ mes, cambio, abierta }: { mes: MesFinanzas; cambio: number | null; abierta?: boolean }) {
  const [ver, setVer] = useState(!!abierta)
  return <li className={f.mes} data-abierta={ver || undefined}>
    <button type="button" className={f.mesCabeza} onClick={() => setVer(v => !v)} aria-expanded={ver}>
      <b>{mayus(nombreMes(mes.mes))}</b>
      <span>{tr('entró')} {formatoMonto(mes.entro, mes.moneda)}</span>
      <span>{tr('salió')} {formatoMonto(mes.salio, mes.moneda)}</span>
      <span className={f.mesEspacio}>{tr('espacio')} {formatoMonto(mes.espacio, mes.moneda)}{cambio !== null ? <em data-sube={cambio >= 0 || undefined}>{cambio >= 0 ? '+' : '−'}{formatoMonto(Math.abs(cambio))}</em> : null}</span>
      <ChevronDown size={15} aria-hidden className={f.flecha} />
    </button>
    {ver && <div className={f.mesCuerpo}>
      <Renglones titulo={tr('Entró')} filas={mes.entradas} moneda={mes.moneda} />
      <Renglones titulo={tr('Salió')} filas={mes.salidas} moneda={mes.moneda} />
      <div className={f.decision}>
        <small>{tr('Tu decisión')}</small>
        {mes.decision.length ? <ul>{mes.decision.map((d, i) => <li key={i}>{d}</li>)}</ul> : <p>{tr('Sin decisión escrita todavía.')}</p>}
        {mes.tanteo && <p className={f.tanteo}>{tr('Antes de mirar creías: «{tanteo}»', { tanteo: mes.tanteo })}</p>}
      </div>
    </div>}
  </li>
}

function Renglones({ titulo, filas, moneda }: { titulo: string; filas: MesFinanzas['entradas']; moneda: string | null }) {
  return <div className={f.renglones}>
    <small>{titulo}</small>
    {filas.length ? <ul>{filas.map((r, i) => <li key={i}><span>{r.concepto}</span><b>{formatoMonto(r.monto, moneda)}</b></li>)}</ul> : <p>{tr('Sin renglones en el cierre.')}</p>}
  </div>
}
