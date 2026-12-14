---
name: llamada-de-venta
description: "El guion de tu llamada de venta, armado desde tu oferta y tu avatar y dibujado en tu Lienzo como un proceso que se sigue: un riel con las diez estaciones y sus minutos (antes, conexión, marco, punto A, punto B, chequeo, pitch, dudas, precio y cobro), las preguntas en cajas con flechas, un semáforo verde/rojo en cada estación (el rojo regresa o reagenda), columnas por perfil de tu avatar y los paneles de anotar literal, la estrella polar, las tres objeciones y lo que nunca se hace. Las preguntas salen de tu avatar y tu oferta, no de una plantilla. También revisa una llamada grabada contra el guion. Usar ante «guion de ventas», «guion de venta», «mi llamada de venta», «arma mi lienzo de la llamada», «el lienzo de mi llamada», «script de ventas», «cómo llevo mi llamada de venta», «revisa mi llamada», «¿qué hice mal en esta venta?», «¿por qué no la cerré?» o al pegar la transcripción de una llamada de venta."
metadata:
  resumen: "Arma el guion de tu llamada de venta con tu oferta y tu avatar, y te lo dibuja en tu Lienzo para seguirlo en cada llamada."
---

# La llamada de venta: un proceso, no persuasión

Una llamada de venta no depende de tu labia: son las mismas estaciones y las mismas preguntas cada vez, y la persona
llega sola a la conclusión de comprar. Esta skill arma **su** guion (con su oferta, su avatar y las palabras de su
cliente) y se lo dibuja en su Lienzo para tenerlo enfrente en cada llamada. El método completo, con el porqué de cada
estación: `references/metodo.md`. Léelo antes de adaptar nada.

## Dónde vive

- **La fuente:** `.claude/memory/project/mi-negocio/llamada.json` (esquema `arbrain.llamada/v1`; cada campo en
  `references/datos.md`; un caso completo inventado en `references/ejemplo.json`).
- **Lo que se genera:** la página «La llamada de venta · <su oferta>» en su Lienzo. No se edita a mano la fuente
  dibujada: se cambia `llamada.json` y se vuelve a correr. Lo que él mueva o edite en el Lienzo se respeta.
- **Lo que lee y no escribe:** `02-oferta.md` (skill `oferta`), `avatar.md` y `voz-del-cliente.json`
  (`arquitectura-marketing`), en la misma carpeta.

## La pluma

```bash
L=".claude/skills/llamada-de-venta/scripts/llamada.py"
python3 $L nuevo [--oferta "<nombre>"]   # siembra llamada.json con el método y lo que ya dicen su oferta y su avatar
python3 $L revisar                        # qué sigue de fábrica y hay que hacer suyo (no escribe nada)
python3 $L lienzo                         # dibuja o actualiza la página en su Lienzo
python3 $L lienzo --ensayo                # lo mismo, sin escribir: dice qué cambiaría
```

- En Windows usa `python` si `python3` no existe. `--carpeta <ruta>` cambia dónde busca (por defecto `mi-negocio/`).
- Código 2: falta algo o el archivo tiene un error (la lista dice qué). Código 3 (`alto`): ya existe su guion; se
  continúa, no se reemplaza.
- `lienzo` solo escribe dentro de la app Arbrain; fuera dice `sin_app` y no toca nada. Devuelve `paginaId`.
- Volver a correrlo es seguro: actualiza lo suyo y respeta lo que una mano movió, editó o borró (`de_la_mano`,
  `no_repuestos`). Si devuelve `bloqueados`, hay candados: pregunta antes de tocar.
- Para enseñársela: `mostrar` del MCP `cabina` con `vista: "lienzo"` y su `paginaId`.

## Cómo conduces

1. **Lee primero.** `nuevo` guarda en `de_tu_oferta` y `de_tu_avatar` lo que encontró. Ábrelo junto con
   `02-oferta.md` y `avatar.md` completos. Dile en una línea qué ya tienes y qué falta. **Sin oferta no hay pitch ni
   precio:** si no existe `02-oferta.md`, propón armarla primero con `oferta` (o, si tiene prisa, solo avatar,
   promesa, garantía y precio).
2. **Adapta, no copies.** Recorre `revisar` → `faltan` y llena cada parte con su material (la tabla «Cómo se adapta» de
   `references/metodo.md` dice de dónde sale cada una). Las preguntas van en palabras de **su** cliente, para **su**
   oferta: si vende a clínicas, se pregunta por pacientes y citas, no por «clientes» en abstracto.
3. **Pregunta solo lo que falte,** de una en una, con tu propuesta: «¿tus dos perfiles son el que empieza y el que ya
   tiene equipo, o es uno solo?». Máximo dos preguntas por mensaje. Lo que no sepa queda como hueco y `revisar` lo
   seguirá diciendo; no se inventa.
4. **Dibuja pronto.** Con perfiles y punto A ya suyos, corre `lienzo`: verlo le aclara más que leerlo. Luego afinan.
5. **Cierra en cuatro líneas:** dónde quedó la página, qué falta por hacer suyo, y cómo se usa: abierta en otra pantalla
   durante la llamada, de arriba abajo, sin saltarse estaciones.

## Las formas de usarla

| Dice | Hacer |
|---|---|
| «Arma mi guion de ventas», «arma mi lienzo de la llamada» | `nuevo`, lee lo sembrado, adapta, `revisar`, pregunta lo que falte, `lienzo` |
| «Cambió mi precio», «ya tengo garantía», «agrega esta pregunta» | Edita `llamada.json` y `lienzo`. Si es de la oferta, cámbialo también en `02-oferta.md` (skill `oferta`) |
| «Revisa mi llamada», «¿qué hice mal?», pega una transcripción | Recórrela estación por estación contra su `llamada.json` (`references/metodo.md`, «Después de cada llamada»): qué estación se saltó, si dijo el precio antes, si encontró la estrella polar, qué objeción quedó viva, si cobró en la llamada. Una mejora concreta y, con su sí, al guion |
| «Me preguntan el precio antes» | El precio es su as: «Te lo digo al final, cuando sepa si te puedo ayudar». Está en el marco |

## Reglas

- **Nada inventado.** Ni casos, ni testimonios, ni cifras, ni cupos que no existen. Una prueba que no tiene se queda
  como hueco: «tu prueba: ___».
- **Sus palabras.** Lo que dice su cliente va entre comillas como lo dijo. Las personas, por su rol; sin nombres.
- **El precio es suyo.** Sale de su oferta; tú no lo propones aquí. Si no lo tiene, va a `oferta` (pieza 10).
- **Uno o dos perfiles.** Más perfiles es señal de que su marketing trae a todos: díselo una vez.
- **El freno sigue igual.** No mandas nada a nadie ni agendas llamadas. El guion es para él.

## Qué NO hace

- Armar la oferta pieza por pieza → `oferta`. El avatar, el mensaje o la página de ventas → `arquitectura-marketing`.
- Conseguir prospectos o agendar llamadas → `contacto-en-frio`. El seguimiento de un cliente ya cerrado → `clientes`.
- Un diagrama libre de cajas y flechas → `canvas`. El mapa de un negocio → `mapa-vivo`.
