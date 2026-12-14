// Finanzas del alumno (26 nov 2026, Daniel para Rumbo: «quiero que sepa que hay una seccion de finanzas en el cerebro
// artificial, y que lo unico que debe hacer es subir sus estado de cuenta cada mes»). La sección existe en la edición
// cliente, lee los cierres de SU cerebro (mi-rumbo/finanzas/AAAA-MM.md), guarda los estados sin pisar nada y nunca
// enseña impuestos ni la sección de la instalación original. Cifras inventadas: nadie real.
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Module from 'node:module'
import {
  APIS_CLIENTE, apiPermitidaEnCliente, paginaPermitidaEnCliente, SECCIONES_PANEL_CLIENTE, seccionPanelPermitida, vistaPermitidaEnCliente,
} from '../../src/lib/edicion'
import {
  CARPETA_ANTERIOR, CARPETA_ESTADOS, CARPETA_FINANZAS, cambioEspacio, formatoMonto, juntarMeses, leerMes, mesPorCerrar, nombreEstadoSeguro,
  parsearMonto, resumenFinanzasAlumno, type RespuestaFinanzas,
} from '../../src/features/finanzas-alumno/modelo'
import { guardarEstado, leerFinanzas, EstadoRechazado } from '../../src/features/finanzas-alumno/servidor'

// Los módulos CSS no existen en node: cada clase es su propio nombre. El componente se carga después (import dinámico).
;(Module as unknown as { _extensions: Record<string, (m: { exports: unknown }) => void> })._extensions['.css'] = (m) => {
  m.exports = new Proxy({}, { get: (_, k) => (k === '__esModule' ? false : String(k)) })
}
const componente = () => import('../../src/features/finanzas-alumno/FinanzasAlumno')

const OCTUBRE = `# Finanzas · octubre 2026
Fuente: estados de cuenta de banco y tarjeta (en estados/, solo en esta computadora) + cajero
## Entró
- Trabajo: $28,000
- Proyecto 4,500
**Total entró: $32,500**
## Salió
- Renta: $9,000
- comida 6,200 · transporte ______ · cajero 2,000
- (pago a la tarjeta $7,500 = transferencia, no gasto)
**Total salió: $21,400**
## El espacio
**entró − salió = $11,100**  (tanteo previo: «como 5 mil»)
## Mi decisión
- Cancelar dos suscripciones
## Lo revisa el siguiente cierre
- ¿Se cumplió la decisión? ¿Creció el espacio?
`

test('lee el cierre con el formato de Rumbo: totales, renglones sin la transferencia ni los huecos, espacio y decisión', () => {
  const m = leerMes('2026-10', OCTUBRE)
  assert.equal(m.entro, 32500)
  assert.equal(m.salio, 21400)
  assert.equal(m.espacio, 11100)
  assert.deepEqual(m.entradas, [{ concepto: 'Trabajo', monto: 28000 }, { concepto: 'Proyecto', monto: 4500 }])
  assert.deepEqual(m.salidas.map(r => r.concepto), ['Renta', 'comida', 'cajero'])
  assert.ok(!m.salidas.some(r => /tarjeta/i.test(r.concepto)), 'el pago a la tarjeta no es una salida')
  assert.deepEqual(m.decision, ['Cancelar dos suscripciones'])
  assert.equal(m.tanteo, 'como 5 mil')
})

test('lo que el archivo no dice queda «sin dato», nunca en cero; el espacio solo se resta con los dos totales', () => {
  const m = leerMes('2026-11', '# Finanzas · noviembre 2026\n## Entró\n- Trabajo: $28,000\n**Total entró: $28,000**\n## Salió\n**Total salió: sin dato**\n')
  assert.equal(m.entro, 28000)
  assert.equal(m.salio, null)
  assert.equal(m.espacio, null)
  assert.equal(formatoMonto(m.salio), 'sin dato')
  const r = leerMes('2026-12', '**Total entró: 10000 MXN**\n**Total salió: $12,500.50**\n')
  assert.equal(r.espacio, -2500.5)
  assert.equal(r.moneda, 'MXN')
  assert.equal(formatoMonto(r.espacio, r.moneda), '−$2,500.50 MXN')
})

test('montos en la forma en que la gente los escribe', () => {
  for (const [t, n] of [['$32,500', 32500], ['32500 MXN', 32500], ['-$1,200.50', -1200.5], ['$ 9 000', 9000], ['32.500,50', 32500.5], ['sin dato', null], ['$28,000.', 28000]] as const) {
    assert.equal(parsearMonto(t), n, t)
  }
})

test('los meses van del más nuevo al más viejo; la carpeta de Rumbo manda sobre la de antes; el cambio del espacio', () => {
  const nuevo = leerMes('2026-10', OCTUBRE)
  const viejo10 = leerMes('2026-10', '**Total entró: 1**', 'anterior')
  const viejo09 = leerMes('2026-09', '**Total entró: $30,000**\n**Total salió: $25,000**', 'anterior')
  const meses = juntarMeses([nuevo], [viejo10, viejo09])
  assert.deepEqual(meses.map(m => `${m.mes}:${m.origen}`), ['2026-10:rumbo', '2026-09:anterior'])
  assert.equal(cambioEspacio(meses, 0), 6100)
  assert.equal(cambioEspacio(meses, 1), null)
  assert.equal(mesPorCerrar('2026-12-01'), '2026-11')
  assert.equal(mesPorCerrar('2027-01-01'), '2026-12')
})

test('la edición cliente abre Finanzas (página, API, «+» y vista) y deja fuera lo de la instalación original', () => {
  assert.ok(paginaPermitidaEnCliente('/finanzas'))
  assert.ok(!paginaPermitidaEnCliente('/finanzas/cobros'), 'cobros es Polar del autor')
  assert.ok(apiPermitidaEnCliente('/api/mis-finanzas'))
  assert.ok(apiPermitidaEnCliente('/api/mis-finanzas/estados'))
  assert.ok(!apiPermitidaEnCliente('/api/finanzas'), 'la API de finanzas del autor sigue fuera')
  assert.ok(!(APIS_CLIENTE as readonly string[]).includes('/api/finanzas'))
  assert.ok((SECCIONES_PANEL_CLIENTE as readonly string[]).includes('finanzas'))
  assert.ok(seccionPanelPermitida('finanzas', true))
  assert.ok(vistaPermitidaEnCliente('finanzas', true))
  // El daemon ofrece la misma vista y la misma sección (tools.ts), y Levy tiene su ayuda.
  const tools = readFileSync(join(__dirname, '..', '..', 'server', 'src', 'cabina', 'tools.ts'), 'utf8')
  assert.match(/VISTAS_CLIENTE = \[[^\]]+\]/.exec(tools)?.[0] ?? '', /'finanzas'/)
  assert.match(/SECCIONES_PANEL_CLIENTE = \[[^\]]+\]/.exec(tools)?.[0] ?? '', /'finanzas'/)
  assert.match(readFileSync(join(__dirname, '..', '..', 'server', 'src', 'cabina', 'ayuda.ts'), 'utf8'), /finanzas: `Finanzas: el dinero de/)
  // En el alumno, la vista y la página montan SU sección, nunca la de Polar.
  const vista = readFileSync(join(__dirname, '..', '..', 'src', 'features', 'cabina', 'vistas', 'Finanzas.tsx'), 'utf8')
  assert.match(vista, /if \(CLIENTE\) return <FinanzasAlumno/)
  const pagina = readFileSync(join(__dirname, '..', '..', 'src', 'app', '(main)', 'finanzas', 'page.tsx'), 'utf8')
  assert.match(pagina, /if \(esEdicionCliente\(\)\) return <FinanzasAlumnoSeccion \/>/)
})

test('disco: lee los cierres de su cerebro (y de la carpeta de antes) y guarda estados sin pisar, con su .gitignore', () => {
  const raiz = mkdtempSync(join(tmpdir(), 'finanzas-alumno-'))
  try {
    mkdirSync(join(raiz, CARPETA_FINANZAS), { recursive: true })
    mkdirSync(join(raiz, CARPETA_ANTERIOR), { recursive: true })
    writeFileSync(join(raiz, CARPETA_FINANZAS, '2026-10.md'), OCTUBRE)
    writeFileSync(join(raiz, CARPETA_FINANZAS, 'cuentas.csv'), 'nombre,tipo\n')
    writeFileSync(join(raiz, CARPETA_FINANZAS, 'notas.md'), '# no es un mes')
    writeFileSync(join(raiz, CARPETA_ANTERIOR, '2026-09.md'), '**Total entró: $30,000**\n**Total salió: $25,000**')
    const vacio = leerFinanzas(raiz)
    assert.deepEqual(vacio.meses.map(m => m.mes), ['2026-10', '2026-09'])
    assert.deepEqual(vacio.estados, [])

    const a = guardarEstado(raiz, { nombre: 'Estado Octubre (Banco).PDF', bytes: new Uint8Array([37, 80, 68, 70]) })
    const b = guardarEstado(raiz, { nombre: 'Estado Octubre (Banco).PDF', bytes: new Uint8Array([1]) })
    assert.equal(a, 'Estado-Octubre-Banco.pdf')
    assert.equal(b, 'Estado-Octubre-Banco-2.pdf')
    assert.deepEqual([...readFileSync(join(raiz, CARPETA_ESTADOS, a))], [37, 80, 68, 70], 'el primero no se pisó')
    assert.match(readFileSync(join(raiz, CARPETA_ESTADOS, '.gitignore'), 'utf8'), /^\*$/m)
    assert.equal(guardarEstado(raiz, { nombre: '../../tarjeta.csv', bytes: new Uint8Array([1]) }), 'tarjeta.csv')
    assert.ok(existsSync(join(raiz, CARPETA_ESTADOS, 'tarjeta.csv')) && !existsSync(join(raiz, 'tarjeta.csv')))
    assert.throws(() => guardarEstado(raiz, { nombre: 'virus.exe', bytes: new Uint8Array([1]) }), EstadoRechazado)
    assert.throws(() => guardarEstado(raiz, { nombre: 'vacio.pdf', bytes: new Uint8Array() }), EstadoRechazado)
    assert.equal(nombreEstadoSeguro('sin-extension'), null)
    assert.deepEqual(leerFinanzas(raiz).estados.map(e => e.nombre).sort(), ['Estado-Octubre-Banco-2.pdf', 'Estado-Octubre-Banco.pdf', 'tarjeta.csv'])
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

test('la sección pinta el espejo: entró, salió y espacio, el cambio contra el mes anterior, subir y el recordatorio; sin SAT', async () => {
  const { CuerpoFinanzas } = await componente()
  const datos: RespuestaFinanzas = {
    activo: true, carpeta: CARPETA_FINANZAS,
    meses: juntarMeses([leerMes('2026-10', OCTUBRE), leerMes('2026-09', '**Total entró: $30,000**\n**Total salió: $25,000**')], []),
    estados: [{ nombre: 'banco-octubre.pdf', bytes: 10, subido: Date.UTC(2026, 10, 2) }],
    rutina: { existe: true, activa: false, proxima: null },
  }
  const h = renderToStaticMarkup(createElement(CuerpoFinanzas, { data: datos, grande: true }))
  assert.match(h, /data-estado="lista"/)
  for (const t of ['Entró', 'Salió', 'El espacio', '\\$32,500', '\\$21,400', '\\$11,100', '\\$6,100 contra septiembre de 2026', 'Subir estados de cuenta', 'Ciérralo con Levy', 'banco-octubre.pdf', 'El día 1, Levy te pide tus estados', '>Encender<', 'Cancelar dos suscripciones']) {
    assert.match(h, new RegExp(t), t)
  }
  assert.doesNotMatch(h, /SAT|impuesto|te queda|Polar|runway/i)
  assert.match(resumenFinanzasAlumno(datos) ?? '', /octubre de 2026: entró \$32,500, salió \$21,400, espacio \$11,100/)

  const vacia = renderToStaticMarkup(createElement(CuerpoFinanzas, { data: { ...datos, meses: [], estados: [], rutina: { existe: true, activa: true, proxima: 1798786800 } } }))
  assert.match(vacia, /data-estado="vacia"/)
  assert.match(vacia, /Empieza con los estados de tu último mes completo/)
  assert.match(vacia, /Encendida\. La próxima/)
  assert.doesNotMatch(vacia, />Encender</)
})
