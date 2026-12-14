import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cargarFichas, cargarPreguntas } from './datos.js'
import { Fase1Invalida, jeffreys, leerDirectoFase1, leerFichaMd, leerPartidasFase1, leerPrediccionesCsv, leerPreguntasJson, leerResolucionesCsv } from './fase1.js'
import { importarFase1 } from './importar.js'
import { dirFase1 } from './rutas.js'

const FICHA = `# Ficha: Narnia (estado al 2 dic 2026)

**Rol en el tablero:** secundario. Decide el invierno [1].
**Quién decide de verdad:** el poder está en dos polos:
- **La Reina.** Manda por decreto [2].
- **El León.** Vuelve a veces.

Además: el Consejo.

## Qué quiere (por lo que dice)
- **Reina, 1 dic.** Que siga el invierno [1].

## Qué quiere (por lo que hace)
- **Zona gris:**
  - Hiela ríos.
  - Cierra pasos [2].

## Recursos
- Lobos [3].

## Límites y presiones
- La primavera (lectura).

## Qué sabe y qué no sabe (niebla de guerra)
- Lectura: no sabe del armario [9].

## Líneas rojas y palancas
- Ninguna rendición.

## Lectura (interpretación marcada, no hecho)
- Lectura: el invierno no dura.
- Puede perder.

## Anexo raro
- Algo más.

## Fuentes
[1] Gaceta — El invierno — https://narnia.example/invierno — 1 dic 2026
[2] Crónica — Decretos — https://narnia.example/decretos. — nov 2026
[3] Bestiario — Lobos — sin enlace
`

describe('lector de fichas de la fase 1 (CONTRATO-FASE1.md)', () => {
  it('lee encabezado, secciones, viñetas anidadas, refs, lectura y fuentes', () => {
    const { ficha: f, avisos } = leerFichaMd('narnia', FICHA)
    expect(f).toMatchObject({ id: 'narnia', actor: 'Narnia', estadoAl: '2 dic 2026', rango: 'secundario' })
    expect(f.rol).toBe('secundario. Decide el invierno [1].')
    expect(f.quienDecide).toMatch(/dos polos:\n- \*\*La Reina\.\*\*.*\n.*León.*\n\nAdemás: el Consejo\./s)
    expect(f.quiereDice).toEqual([{ texto: '**Reina, 1 dic.** Que siga el invierno [1].', refs: [1], lectura: false }])
    expect(f.quiereHace[0].texto).toBe('**Zona gris:**\n  - Hiela ríos.\n  - Cierra pasos [2].')
    expect(f.quiereHace[0].refs).toEqual([2])
    expect(f.limites[0].lectura).toBe(true)
    expect(f.sabe[0]).toMatchObject({ lectura: true, refs: [9] })
    expect(f.lectura.every(v => v.lectura)).toBe(true)
    expect(f.otras).toEqual([{ titulo: 'Anexo raro', vinetas: [{ texto: 'Algo más.', refs: [], lectura: false }] }])
    expect(f.fuentes.map(x => [x.n, x.url, x.fecha])).toEqual([[1, 'https://narnia.example/invierno', '1 dic 2026'], [2, 'https://narnia.example/decretos', 'nov 2026'], [3, null, 'sin enlace']])
    expect(avisos).toEqual(['jugadores/narnia.md: sección que el contrato no conoce, conservada en «otras»: «Anexo raro»', 'jugadores/narnia.md: cita [9] sin fuente en «## Fuentes»'])
  })
  it('falla con el archivo y el campo si cambia la forma', () => {
    expect(() => leerFichaMd('x', FICHA.replace('## Recursos', '## Activos'))).toThrow(/jugadores\/x\.md: falta la sección .*recursos/)
    expect(() => leerFichaMd('x', FICHA.replace('# Ficha: Narnia', '# Narnia'))).toThrow(Fase1Invalida)
    expect(() => leerFichaMd('x', FICHA.replace('**Rol en el tablero:**', '**Papel:**'))).toThrow(/Rol en el tablero/)
    expect(() => leerFichaMd('x', FICHA.replace(/## Fuentes[\s\S]*$/, ''))).toThrow(/Fuentes/)
    expect(() => leerFichaMd('x', FICHA + '\n## Recursos\n- otra vez\n')).toThrow(/repetida/)
  })
  it('lee preguntas.json con los campos del contrato y rechaza lo que no cumple', () => {
    const q = { id: 'P01', pregunta_es: '¿?', pregunta_original: '?', fecha_resolucion: '2026-12-31', actores: ['iran'], teatro: 't', criterio_original: 'c', url: 'u', mercado_creado: '2026-08-07T00:00:00Z', precio_mercado: 0.785, best_bid: 0.78, best_ask: 0.79, liquidez_baja: false, otro: 1 }
    expect(leerPreguntasJson(JSON.stringify([q]), '2026-12-02T16:29:50+00:00')[0]).toMatchObject({ id: 'P01', fechaResolucion: '2026-12-31', mercado: { precio: 0.785, bid: 0.78, ask: 0.79, liquidezBaja: false, capturado: '2026-12-02T16:29:50+00:00' } })
    expect(() => leerPreguntasJson(JSON.stringify([{ ...q, criterio_original: undefined }]))).toThrow(/P01 no trae «criterio_original»/)
    expect(() => leerPreguntasJson(JSON.stringify([{ ...q, precio_mercado: 78.5 }]))).toThrow(/fuera de \[0,1\]/)
    expect(() => leerPreguntasJson(JSON.stringify([{ ...q, fecha_resolucion: '31/12/2026' }]))).toThrow(/AAAA-MM-DD/)
  })
  it('lee las condiciones que produce la fase 1: directo, partidas terminadas y PREDICCIONES.csv', () => {
    expect(leerDirectoFase1(JSON.stringify({ P01: { p_promedio: 0.806, muestras: [0.8, 0.83] } }))).toEqual({ fuente: 'directo/agregado.json', p: { P01: 0.806 }, detalle: { P01: '2 muestras' } })
    const d = mkdtempSync(join(tmpdir(), 'fase1-'))
    const arb = (g: string, t: string, res: Record<string, unknown>) => { mkdirSync(join(d, 'partidas', g, t), { recursive: true }); writeFileSync(join(d, 'partidas', g, t, 'arbitro.json'), JSON.stringify({ respuesta: { resoluciones: res } })) }
    // regla de motor/agregar.py: solo cuentan las partidas que completaron t1–t3
    for (const t of ['t1', 't2', 't3']) arb('partida-01', t, t === 't1' ? { P01: { si: false }, P10: { si: false } } : { P10: { si: false } })
    for (const t of ['t1', 't2', 't3']) arb('partida-02', t, t === 't2' ? { P10: { si: true } } : { P01: { si: false } })
    arb('partida-03', 't1', { P01: { si: true } })                                    // a medio jugar: no cuenta
    const qs = [{ id: 'P01', fechaResolucion: '2026-12-31' }, { id: 'P10', fechaResolucion: '2027-06-30' }]
    const r = leerPartidasFase1(d, qs)!
    expect(r.fuente).toBe('partidas/ (2 de 3 completas)')
    expect(r.detalle).toEqual({ P01: '0/2 partidas', P10: '1/2 partidas' })
    expect(r.p.P01).toBeCloseTo(jeffreys(0, 2))
    // si agregar.py ya escribió partidas/resultados.json, manda ese
    writeFileSync(join(d, 'partidas', 'resultados.json'), JSON.stringify({ n_partidas: 3, por_partida: { 'partida-01': { P01: { si: true } }, 'partida-02': { P01: { si: false } }, 'partida-03': { P01: { si: false } } } }))
    expect(leerPartidasFase1(d, qs)).toMatchObject({ fuente: 'partidas/resultados.json', detalle: { P01: '1/3 partidas' } })
    // PREDICCIONES.csv con la forma de FORMATO.md: clave `id`, texto con comas entre comillas, columnas extra
    const pred = 'id,pregunta,pregunta_original,fecha_resolucion,teatro,actores,mercado,modelo_directo,simulacion,sim_k,sim_n,sim_frecuencia,directo_muestras\n'
      + 'P01,"¿Sigue vigente el alto el fuego, Israel–Irán?","Israel x Iran ceasefire, continues?",2026-12-31,Teatro,iran;israel,0.785,0.806,0.786,5,6,0.833,0.8;0.83\n'
      + 'P02,"¿Rusia ""golpea"" a la UE?",x,2026-12-31,T,rusia,16.1,9.2,,,,,\n'
    expect(leerPrediccionesCsv(pred)).toMatchObject({ directo: { p: { P01: 0.806, P02: 0.092 } }, simulacion: { p: { P01: 0.786 } }, mercado: { p: { P01: 0.785, P02: 0.161 } } })
    // columnas de calificación o de conteo no se confunden con la probabilidad
    expect(leerPrediccionesCsv('liquidez,id,brier_directo,simulacion_k_n,directo,simulacion\nalta,P01,0.04,5/6,0.8,0.786\n')).toMatchObject({ directo: { p: { P01: 0.8 } }, simulacion: { p: { P01: 0.786 } } })
  })
  it('lee RESOLUCIONES.csv de la fase 1 y quita el bloque YAML de una ficha', () => {
    expect(leerResolucionesCsv('id,resultado,fecha,fuente\nP01,1,2026-12-31,https://x\nP02,,,https://y\nP03,anulada,2027-01-02,z\n')).toEqual({ P01: { resultado: 1, fecha: '2026-12-31', fuente: 'https://x' }, P03: { resultado: null, fecha: '2027-01-02', fuente: 'z' } })
    expect(() => leerResolucionesCsv('id,resultado\nP01,quizá\n')).toThrow(/vale 1, 0/)
    const conYaml = '---\nid: narnia\nclase: secundario\n# no es título\n---\n' + FICHA
    expect(leerFichaMd('narnia', conYaml).ficha).toEqual(leerFichaMd('narnia', FICHA).ficha)
  })
})

describe('importar (fichas y preguntas como datos versionados)', () => {
  const lab = dirFase1()
  it.skipIf(!existsSync(join(lab, 'jugadores')))('importa la fase 1 real a una carpeta temporal; re-importar igual es no-op; otro contenido exige otra versión', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'mundo-raiz-'))
    const r = importarFase1({ dir: lab, version: 'v1', raiz })
    expect(r.fichas).toBe('nueva')
    expect(r.jugadores).toContain('iran')
    expect(importarFase1({ dir: lab, version: 'v1', raiz })).toMatchObject({ fichas: 'igual', preguntas: 'igual', huella: r.huella })
    const f = cargarFichas('v1', raiz)
    expect(f.huella).toBe(r.huella)
    expect(f.fichas.iran.actor).toBe('Irán')
    expect(f.mundo.length).toBeGreaterThan(0)
    expect(cargarPreguntas('v1', raiz).preguntas.length).toBeGreaterThan(0)
    // una copia del laboratorio con una ficha cambiada no puede reescribir v1
    const copia = mkdtempSync(join(tmpdir(), 'lab-copia-'))
    cpSync(join(lab, 'jugadores'), join(copia, 'jugadores'), { recursive: true })
    cpSync(join(lab, 'mundo'), join(copia, 'mundo'), { recursive: true })
    cpSync(join(lab, 'motor', 'preguntas.json'), join(copia, 'motor', 'preguntas.json'))
    writeFileSync(join(copia, 'jugadores', 'iran.md'), readFileSync(join(lab, 'jugadores', 'iran.md'), 'utf8').replace('## Recursos\n', '## Recursos\n- Uno más.\n'))
    expect(() => importarFase1({ dir: copia, version: 'v1', raiz })).toThrow(/otro contenido.*v2/)
    expect(importarFase1({ dir: copia, version: 'v2', raiz, exigirInterno: false }).fichas).toBe('nueva')
    expect(cargarFichas('v2', raiz).fichas.iran.recursos[0].texto).toBe('Uno más.')
  })
  it('la versión v1 versionada en git carga y trae a los actores de todas sus preguntas', () => {
    const f = cargarFichas('v1'), q = cargarPreguntas('v1')
    for (const p of q.preguntas) for (const a of p.actores) expect(f.fichas[a], `${p.id} → ${a}`).toBeDefined()
    expect(f.huella).toBe(f.indice.huella)
  })
})
