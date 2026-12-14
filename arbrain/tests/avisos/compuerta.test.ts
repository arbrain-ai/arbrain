import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {compuerta,enSilencio,huellaAviso,minutoCivil} from '../../src/features/avisos/compuerta'

// Horas de Morelia (UTC-6 todo el año).
const mx = (iso: string) => new Date(`${iso}-06:00`)
const vigia = {source:'vigia-seguridad',title:'Seguridad: VPS',body:'Disco al 90.1% y el guardián no logró bajarlo',url:'/panel'}

test('silence runs from 21:30 to 05:30 Morelia time and nowhere else',()=>{
  assert.equal(minutoCivil(mx('2026-12-08T21:29')),21*60+29)
  assert.equal(enSilencio(mx('2026-12-08T21:29')),false)
  assert.equal(enSilencio(mx('2026-12-08T21:30')),true)
  assert.equal(enSilencio(mx('2026-12-09T02:00')),true)
  assert.equal(enSilencio(mx('2026-12-09T05:29')),true)
  assert.equal(enSilencio(mx('2026-12-09T05:30')),false,'the 05:30 briefing rings')
  assert.equal(enSilencio(mx('2026-12-09T12:00')),false)
})

test('the same alert that already rang inside 24 h stays in the bell; numbers do not make it new',()=>{
  const previos=[{...vigia,created_at:mx('2026-12-08T09:00').toISOString()}]
  const otra={...vigia,body:'Disco al 90.4% y el guardián no logró bajarlo'}
  assert.equal(huellaAviso(otra),huellaAviso(vigia))
  assert.deepEqual(compuerta({aviso:otra,previos,ahora:mx('2026-12-08T15:00')}),{sonar:false,motivo:'repetido'})
  assert.deepEqual(compuerta({aviso:otra,previos,ahora:mx('2026-12-09T09:01')}),{sonar:true},'after 24 h it may ring once more')
  assert.deepEqual(compuerta({aviso:otra,previos,ahora:mx('2026-12-08T15:00'),empeora:true}),{sonar:true},'getting worse rings again')
})

test('a different cause is not a repeat',()=>{
  const previos=[{...vigia,created_at:mx('2026-12-08T09:00').toISOString()}]
  assert.deepEqual(compuerta({aviso:{...vigia,body:'Puerto 5432 abierto a internet'},previos,ahora:mx('2026-12-08T10:00')}),{sonar:true})
})

test('at night nothing rings except the interrupt class, which still respects the repeat rule',()=>{
  const ahora=mx('2026-12-08T02:42')
  assert.deepEqual(compuerta({aviso:vigia,previos:[],ahora}),{sonar:false,motivo:'silencio'})
  assert.deepEqual(compuerta({aviso:vigia,previos:[],ahora,interrumpir:true}),{sonar:true})
  assert.deepEqual(compuerta({aviso:vigia,previos:[{...vigia,created_at:mx('2026-12-08T01:00').toISOString()}],ahora,interrumpir:true}),{sonar:false,motivo:'repetido'})
})

test('what is only for knowing stays in the bell: a booked one-to-one, a new lesson, class attendance',()=>{
  const ahora=mx('2026-12-08T12:00')
  assert.deepEqual(compuerta({aviso:{source:'ht-uno-a-uno-agendado',title:'🧭 Fulano agendó su uno a uno 3',body:null,url:null},previos:[],ahora}),{sonar:false,motivo:'saber'})
  assert.deepEqual(compuerta({aviso:{source:'ht-grupales',title:'Nueva lección en Cursos',body:null,url:null},previos:[],ahora}),{sonar:false,motivo:'saber'})
  assert.deepEqual(compuerta({aviso:{source:'ht-grupales',title:'Recap de la grupal listo para tu «va»',body:null,url:null},previos:[],ahora}),{sonar:true},'a recap waiting for his go still rings')
})
