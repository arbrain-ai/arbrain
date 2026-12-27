import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { diaConTecla, focoEnMes, semanasDelMes } from '../../src/features/planning/mes-fecha'

// 22 dic 2026, el dueño: «todo… debería caber en un solo renglón», «esta interfaz me parece muy anticuada» (el calendario del sistema) y
// «el título debería cubrir todo… Hoy y el título y abajo las tareas». Lo que se ve y se mide: tests/planning/un-renglon.mjs.
const fuente = (f: string) => readFileSync(new URL(`../../src/features/planning/${f}`, import.meta.url), 'utf8')

test('el mes: seis semanas de lunes a domingo, con hoy y lo que se está viendo marcados', () => {
  const m = semanasDelMes(new Date(2026, 11, 1), '2026-12-22', '2026-12-22')
  assert.equal(m.length, 6); assert.ok(m.every(f => f.length === 7))
  assert.equal(m[0][0].dia, '2026-11-30'); assert.equal(m[5][6].dia, '2027-01-10')
  const d = m.flat()
  assert.deepEqual(d.filter(x => x.hoy).map(x => x.dia), ['2026-12-22'])
  assert.deepEqual(d.filter(x => x.elegido).map(x => [x.dia, x.inicio, x.fin]), [['2026-12-22', true, true]])
  assert.equal(d.filter(x => x.enMes).length, 31)
  // Febrero que empieza en lunes cabe en cuatro; el menú conserva sus seis renglones para no brincar.
  assert.equal(semanasDelMes(new Date(2027, 1, 1), '2026-12-22', null).length, 6)
})

test('la Semana se marca como un tramo, aunque cruce de mes; sin tramo (Mes, Año) no hay día elegido', () => {
  const d = semanasDelMes(new Date(2026, 11, 1), '2026-12-22', '2026-12-28', '2027-01-03').flat().filter(x => x.elegido)
  assert.equal(d.length, 7); assert.ok(d[0].inicio && !d[0].fin); assert.ok(d[6].fin && !d[6].inicio)
  assert.equal(semanasDelMes(new Date(2026, 11, 1), '2026-12-22', null).flat().filter(x => x.elegido).length, 0)
})

test('teclado: día, semana, extremos de la semana, mes y año; lo demás no es suyo', () => {
  const d = '2026-12-31'
  assert.deepEqual(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].map(k => diaConTecla(d, k)),
    ['2026-12-30', '2027-01-01', '2026-12-24', '2027-01-07', '2026-12-28', '2027-01-03', '2026-11-30', '2027-01-31'])
  assert.equal(diaConTecla(d, 'PageUp', true), '2025-12-31'); assert.equal(diaConTecla(d, 'PageDown', true), '2027-12-31')
  assert.equal(diaConTecla(d, 'a'), null)
  assert.equal(focoEnMes('2026-12-31', new Date(2027, 1, 1)), '2027-02-28', 'el 31 en febrero es el 28')
})

test('la barra: sin botón «Hoy» ni calendario del sistema; a hoy se vuelve con la letra activa o T', () => {
  const cal = fuente('PlanningCalendar.tsx'), css = fuente('planning.module.css')
  const barra = cal.slice(cal.indexOf('<div ref={barraRef}'), cal.indexOf('{filterOpen &&'))
  assert.doesNotMatch(barra, />\{tr\('Hoy'\)\}</); assert.doesNotMatch(barra, /type="date"/)
  assert.match(barra, /<MesFecha /); assert.match(barra, /accionDeEscala\(mode, m\) === 'hoy' \? goToday\(\) : escala\(m\)/)
  assert.match(cal, /case 'today': e\.preventDefault\(\); goToday\(\)/)
  // La fecha manda en el ancho: si algo no cabe, baja la escala antes que cortarla.
  assert.match(css, /\.vistaWrap \{ flex:1 1 auto;/)
})

test('la tarjeta: título hasta dos líneas y, angosta, la cuenta y lo que espera en su propio renglón', () => {
  const css = fuente('franja-plan.module.css'), franja = fuente('FranjaPlan.tsx')
  assert.match(css, /\.seg\[data-objetivo\] \{[^}]*-webkit-line-clamp: 2;/)
  assert.match(css.slice(css.indexOf('@container (max-width: 640px)')), /\.meta \{ order: 2; flex: 1 0 100%;/)
  assert.match(franja, /<div className=\{s\.meta\}>\s*\{cuenta [^]*?\{aviso\}/)
  assert.match(franja, /titulo && cortado && <p className=\{s\.tituloEntero\}>/, 'abierta no repite un título que ya se lee')
})
