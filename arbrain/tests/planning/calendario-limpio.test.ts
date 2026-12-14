import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { AJUSTES_BASE, AJUSTES_FIJOS, VERSION_AJUSTES, leerAjustes } from '../../src/features/planning/ajustes'
import { TRAMO } from '../../src/features/planning/semana-horas'

// Calendario limpio (30 nov 2026, el dueño con capturas de la Semana): sin scroll a cualquier alto, sin el hueco bajo los números, sin
// botones de reportes que no usa, sin hábitos en el Día y un engrane corto («el 80/20 y el resto de la chingada»).
const fuente = (f: string) => readFileSync(new URL(`../../src/features/planning/${f}`, import.meta.url), 'utf8')

test('la Semana entera sin scroll: en horas, a cualquier ancho y zoom; la hora se escala al alto que queda', () => {
  const cal = fuente('PlanningCalendar.tsx'), clara = fuente('SemanaClara.tsx'), horas = fuente('SemanaHoras.tsx')
  assert.match(cal, /const semanaEntera = mode === 'week' && ajustes\.vistaSemana === 'horas' && !\(telefono && tactil\)/)
  assert.match(cal, /data-semana-entera=\{semanaEntera \? '' : undefined\}/)
  assert.match(cal, /<SemanaClara [^]*?entera=\{semanaEntera\}/)
  assert.match(clara, /if \(\(dosColumnas \|\| entera\) && vista === 'horas'\)/, 'la misma rejilla que llena el alto en pantalla completa')
  assert.match(fuente('planning.module.css'), /\.root\[data-unificada\]\[data-semana-entera\] \{ overflow:hidden; \}/)
  assert.match(fuente('escalas-vivas.module.css'), /:global\(\[data-semana-entera\]\) > \.escena \{ flex: 1 1 0;/)
  assert.match(fuente('claridad.module.css'), /\.vista\[data-entera\] > \.rejillaLlena \{ flex: 1 1 0; min-height: 0;/)
  // El piso de la hora ya no desborda en pantallas cortas (antes 26 px: a 720 px de alto la Semana medía 990).
  const piso = Number(/HORA_MIN_LLENAR = (\d+)/.exec(horas)?.[1])
  assert.ok(piso <= 10, `piso de la hora ${piso} px`)
  assert.ok((720 - 42 - 60 - 40) / (TRAMO.hasta - TRAMO.desde) >= piso, 'a 720 px de alto las 17 horas caben')
})

test('la cabecera de días: «LUN 30» en una línea y sin fila vacía de día completo', () => {
  const css = fuente('semana-horas.module.css'), horas = fuente('SemanaHoras.tsx')
  assert.match(css, /\.cab \{ display: flex; flex-direction: row; align-items: center;/)
  assert.match(css, /\.rejilla\[data-minimo\] \.cab \{ flex-direction: column;/, 'siete columnas en el teléfono siguen apiladas')
  assert.match(horas, /\{conFranja && <><div className=\{`\$\{h\.esquina\} \$\{h\.franja\}`\}>/)
  assert.match(horas, /data-sin-franja=\{!conFranja && !tramos\.length \|\| undefined\}/)
})

test('«Mostrar reportes»: apagado por defecto; sin él no hay pie de reportes ni revisión del domingo, ni se abre sola', () => {
  assert.equal(AJUSTES_BASE.mostrarReportes, false)
  assert.equal(leerAjustes(JSON.stringify({ ...AJUSTES_BASE, v: VERSION_AJUSTES, mostrarReportes: true })).mostrarReportes, true, 'se recuerda')
  assert.equal(leerAjustes(JSON.stringify({ v: VERSION_AJUSTES, mostrarReportes: 'si' })).mostrarReportes, false, 'lo inválido vuelve a apagado')
  const cal = fuente('PlanningCalendar.tsx')
  assert.match(cal, /const accesos = EDICION_CLIENTE \|\| ajeno \|\| !ajustes\.mostrarReportes \? \[\]/)
  assert.match(cal, /const conRevision = ajustes\.mostrarReportes && esViva\(mode\)/)
  assert.match(cal, /if \(donde !== 'seccion' \|\| !ajustesRef\.current\.mostrarReportes \|\| new Date\(\)\.getDay\(\) !== 0\) return/)
  assert.match(fuente('Engrane.tsx'), /<Interruptor etiqueta=\{tr\('Mostrar reportes'\)\}[^>]*valor=\{ajustes\.mostrarReportes\}/)
})

test('el Día sin «Hábitos de hoy»: viven en la vista H, donde hoy también se marca el objetivo del día', () => {
  const dia = fuente('DiaVivo.tsx'), h = fuente('HabitosTiempo.tsx')
  assert.doesNotMatch(dia, /HabitosHoy|pieHabitos/)
  assert.match(dia, /sin: null \}/, 'la tarea-objetivo va en la lista del día: se cierra ahí sin la fila de hábitos')
  assert.doesNotMatch(h, /objetivoHoy|Hoy se marca con el objetivo del día/)
})

test('el engrane corto: calendarios en una lista, reportes, Avanzado plegado; lo demás fijo', () => {
  const e = fuente('Engrane.tsx')
  for (const fuera of ['Días a la vista', "'Enfoque'", "'Fines de semana'", 'Pantalla compartida', "tr('Semana')", "tr('Mes')", 'Semanas del mes', "tr('Rango')", "tr('Densidad')", 'Zona horaria', '<ListaCalendarios'])
    assert.ok(!e.includes(fuera), `fuera del engrane: ${fuera}`)
  assert.match(e, /bloquesDeCalendarios\(leyenda\.calendarios\)\.flatMap\(b => b\.calendarios\)/, 'una sola lista, sin grupos')
  const avanzado = e.slice(e.indexOf('<details className={e.avanzado}>'), e.indexOf('</details>'))
  for (const dentro of ['<ZonasDeMiVida />', 'DRIP', '<TarifaRecompra', "'Semana perfecta'", "'Rutina a futuro'", "'Eventos rechazados'", "'Filtros de tareas'", "'Panel de tareas'", "'Atajos'"])
    assert.ok(avanzado.includes(dentro), `en Avanzado: ${dentro}`)
  assert.doesNotMatch(e, /<details className=\{e\.avanzado\} open/, 'plegado al abrir')
  // Lo fijo se aplica al usar los ajustes; lo guardado no se toca.
  assert.deepEqual(AJUSTES_FIJOS, { dias: null, vistaSemana: 'horas', enfoque: true, finDeSemana: true, desde: TRAMO.desde, hasta: TRAMO.hasta, densidad: 'comoda', zona: false, mesVista: 'cuadricula', mesSemanas: 0 })
  assert.match(fuente('ajustes.ts'), /const vigentes = useMemo\(\(\) => \(\{ \.\.\.ajustes, \.\.\.AJUSTES_FIJOS \}\), \[ajustes\]\)/)
  assert.equal(leerAjustes(JSON.stringify({ ...AJUSTES_BASE, v: VERSION_AJUSTES, enfoque: false })).enfoque, false, 'leer respeta lo guardado')
})
