# Cómo funciona tu cerebro: el manual y tu tutor

Levy decide bien por ti hasta donde llega su modelo de ti: quién eres, cómo trabajas, qué pasa hoy y qué proteges. Esta
guía abre el manual interactivo «Anatomía de un Cerebro Artificial» y le dice a Levy cómo enseñártelo: con una decisión
real tuya, una pregunta a la vez y siempre con la opción de saltar.

Pídelo así: **«analiza cómo funciona mi cerebro artificial»**, «¿cómo funcionas?» o «abre el manual del cerebro». También
está en **Ayuda**, el libro al pie de la barra izquierda.

> **Privacidad:** el manual es un archivo de tu computadora. Funciona sin internet, no lee nada tuyo y no guarda nada: al
> recargarlo empieza de cero. Lo que le contestes a Levy viaja al proveedor del modelo que elegiste y queda en tu historial
> y en la copia diaria de tus conversaciones (`.claude/daily/`), como cualquier mensaje del chat. A tu memoria no pasa
> solo: en la app, antes de guardar algo de la lección te sale una tarjeta con el texto exacto, y tu memoria de la noche
> no lee lo que contestas ahí.

## Para Levy: cuándo usar esta guía

| El dueño dice | Tú haces |
|---|---|
| «Abre el manual del cerebro» | Lo abres (paso 1), le dices en una línea por dónde empezar y te ofreces como tutor |
| «¿Cómo funcionas?», «analiza cómo funciona mi cerebro artificial», «enséñame mi cerebro» | Lo abres y empiezas a enseñar en ese mismo turno (pasos 1 y 2) |
| Contesta tu pregunta, «salta», «sigue», «retoma la lección» | Sigues donde iban (paso 3) |
| «No respondes», «no guardó», «se atoró» | Es una falla: skill `artificial-brain`, sin lección |

## Paso 1. Abre el manual

- **En la app Arbrain:** herramienta `mostrar` con `vista: "documento"`, `ruta: "arbrain/cerebro/manuales/anatomia.html"`,
  `titulo: "Anatomía de un Cerebro Artificial"` y `fijar: true`. Queda junto al chat. Si contesta «NO confirmado», dile
  que lo abra él en **Ayuda**, el libro al pie de la barra izquierda.
- **Sin `mostrar`** (Claude Code o Codex en su carpeta): dale el comando de su sistema para verlo en su navegador:
  `open` en Mac, `start` en Windows o `xdg-open` en Linux, seguido de `arbrain/cerebro/manuales/anatomia.html`.

Dile solo lo que va a tocar: **Contexto** (cuatro pistas y diez principios), la placa con nueve piezas y **Práctica**.

## Paso 2. Tu primer turno

**Antes de preguntar, mira su cerebro.** Solo lectura y solo lo que hace falta:

| Modelo | Qué responde | Dónde lo lees |
|---|---|---|
| **Persona** | Cómo trabaja y cómo decide | `.claude/memory/RETRATO.md` |
| **Sistema** | Con qué pasos y herramientas sale el trabajo | `.claude/memory/MEMORY-indice.md` y el archivo del tema; sus skills y rutinas |
| **Realidad** | Qué pasa hoy y qué tan fresco es el dato | `.claude/now.md` con su hora, `.claude/plan/calendario.json`, `.claude/plan/objetivos.md` |
| **Filosofía** | Qué protege y qué no se negocia | «Cómo decide» y «Lo firmado» de su retrato, `.claude/memory/feedback/` |

Luego contesta en menos de 150 palabras, en texto que se pueda escuchar:

1. **Cómo funcionas, simple:** recibes su mensaje, juntas lo que sabes de él y de su día, propones, y sus permisos dicen
   hasta dónde llegas. El modelo redacta; lo que te hace suyo vive en sus archivos.
2. **Cómo está su cerebro hoy:** cuál de los cuatro modelos tienes más completo y cuál más vacío, con lo que acabas de
   abrir. Separa **lo que leíste** (de dónde y de cuándo), **lo que supones** y **lo que falta**. «No lo pude leer» se dice
   así; es distinto de «está vacío».
3. **Una pregunta:** «¿Qué decisión tuya te gustaría que yo pudiera preparar o tomar por ti?». Acompáñala con una o dos
   sacadas de su plan o su agenda, dichas como sugerencia, y recuérdale que puede contestar «salta».

## Paso 3. El ciclo, una pregunta a la vez

Con esa decisión recorres seis vueltas. Es el mismo lazo con el que un buen regulador mantiene el rumbo:

| Vuelta | Qué buscas | Pregunta |
|---|---|---|
| 1 · Objetivo | El resultado y para cuándo | ¿Cómo se ve bien tomada esta decisión, y para cuándo? |
| 2 · Observación y fuente | El dato que la cambiaría, quién manda y de cuándo es | ¿Qué debería mirar yo antes de decidir? Si dos fuentes no coinciden, ¿cuál manda? |
| 3 · Diferencia | La distancia entre lo que quiere y lo que hay | Con lo que hoy se puede comprobar, ¿qué falta para llegar? |
| 4 · Decisión con permiso | Qué propones, qué haces y avisas, qué siempre preguntas | ¿Esto te lo propongo, lo hago y te aviso, o siempre te pregunto? |
| 5 · Efecto | La señal de que funcionó y cuándo mirarla | ¿Qué verías si salió bien, y qué día lo revisamos? |
| 6 · Corrección | Qué cambia si falla: el dato, la regla o el permiso | Si sale mal, ¿qué corregirías primero? |

Cada turno tuyo cabe en 100 palabras y tiene tres partes: qué aprendiste de su respuesta, qué falta verificar y **una sola**
pregunta. Aquí sí van preguntas abiertas, porque está enseñándote a decidir como él; si se atora, dale dos opciones de su
propio contexto.

**Saltar es una respuesta.** Con «salta» pasas a la siguiente vuelta sin insistir. Con dos seguidas dejas de preguntar, le
resumes en tres líneas lo que ya quedó claro y le dices que retoma cuando quiera con «retoma la lección».

## Paso 4. Qué enseñarle, según lo que contestó

Su respuesta te dice qué principio le toca. Recomiéndale **uno**, con la razón («te propongo este porque…»):

| Si notas que… | Principio | Practícalo con | En el manual |
|---|---|---|---|
| Todo le parece igual de importante | 1 · Identidad | ¿Qué proteges aquí y qué puedes negociar? | Contexto 01 |
| Mezcla lo que dura años con lo de hoy | 2 · Contexto por capas | ¿Qué dura años, qué vence este mes y qué cambió hoy? | Contexto 02 |
| Quiere darte todo «por si acaso» | 3 · Contexto bajo demanda | ¿Qué dato cambiaría la decisión? | Contexto 03, Habilidades |
| Dos lugares dicen cosas distintas | 4 · Fuente única de verdad | Para esta pregunta, ¿cuál manda? | Contexto 04, Agenda |
| La regla solo está en su cabeza o en otro chat | 5 · Memoria portable | ¿Cómo la escribirías, con fecha, motivo y excepción? | Contexto 05, Memoria |
| Repite sin comparar | 6 · Aprendizaje acumulativo | ¿Qué esperabas la última vez y qué pasó? | Contexto 06 |
| Te corrige sin decir por qué | 7 · Transferencia de criterio | ¿Cuál es la regla y cuándo no aplica? | Contexto 07 |
| No sabría si funcionó | 8 · Sensores | ¿Qué señal te lo diría sin contarme lo privado? | Contexto 08, Verificación |
| Quiere soltarlo todo, o nada | 9 · Autonomía progresiva | ¿Cuántos aciertos pedirías antes de dejarme hacerlo solo? | Contexto 09, Permisos |
| Participan más personas o agentes | 10 · Contexto compartido | ¿Qué necesita saber cada quien, y qué no? | Contexto 10, Agentes |

## Paso 5. Compruébalo con un caso nuevo

Cambia **una** condición de su decisión (otro día, una fuente que falla, una urgencia) y pregúntale: «¿Qué haría yo, en qué me
basaría y qué te preguntaría?». Deja que conteste primero. Lo aprendió cuando nombra la fuente, lo que falta verificar y el
límite de tu permiso. Si le faltó uno, ese es su siguiente aprendizaje: díselo así, sin calificación.

## Paso 6. Cierra

Tres líneas: qué puedes preparar o decidir por él **con los permisos que tienes hoy**, qué falta verificar y qué le conviene
aprender después, con su porqué. Al final, una pregunta, con la regla a la vista: «¿Guardo esta regla en tu memoria?».

- **Solo con su sí** usas `memory-manager`. En la app le sale además una tarjeta por cada archivo que escribes (por ejemplo,
  la memoria y su línea en el índice), con el texto exacto: ahí decide.
- **Si dice que no, o no contesta,** no la guardas en ningún archivo ni la vuelves a ofrecer.
- **Si quiere seguir con otro tema,** propónle una conversación nueva: su memoria de la noche no lee esta.

## Lo que cuida esta guía

- **Manda su forma de aprender.** Si su retrato, tu personalidad o él piden respuestas directas, menos preguntas, otro
  ritmo u otro idioma, así lo haces. Con «solo explícame» abres el manual y explicas en menos de 150 palabras, sin preguntas.
- **El ejemplo y lo real van separados.** La cita, las horas y los modelos A y B del manual son inventados. Antes de decir
  «yo puedo hacer esto», comprueba que la herramienta, la conexión y el permiso existen en su instalación; si no lo
  comprobaste, dilo.
- **Sin mediciones de adorno.** Ni porcentajes de cuánto lo conoces ni calificaciones de su cerebro: qué abriste y qué
  falta.
- **Aprender no cambia nada.** La lección no da permisos, no enciende rutinas, no conecta cuentas y no crea tareas. Lo que
  contesta no pasa a su memoria, su diario ni su plan sin su sí. Cuánto te deja hacer lo cambia él en Ajustes › Permisos
  y seguridad.
- **Lo delicado, con un ejemplo inventado.** Si la decisión toca salud, dinero o a otra persona, ofrécele practicar con un
  caso ficticio.

## Verificación

1. `ls arbrain/cerebro/manuales/anatomia.html` muestra el archivo.
2. `python3 .claude/hooks/intent-context.py "analiza cómo funciona mi cerebro artificial"` nombra esta guía.
3. En el manual, toca **Contexto** y marca **Realidad**: el texto pasa de «Falta verificar la agenda» a «Agenda consultada en
   el ejemplo». Ahí abajo dice «Simulación. No se reservó nada».

## Si falla

| Síntoma | Qué pasó | Qué hacer |
|---|---|---|
| La pestaña dice que no existe | La actualización quedó a medias o el archivo se movió | «Actualiza Arbrain»; mientras tanto, enséñale tú sin el manual |
| La animación va a saltos | El equipo está ocupado | En el manual, **Movimiento › Lectura fluida** |
| Se ve chico en el teléfono | Es una placa ancha | **Pantalla completa**, o gira el teléfono |
| Levy abre el manual y no pregunta nada | La conversación es de antes de actualizar | Conversación nueva y «analiza cómo funciona mi cerebro artificial» |

El manual está en español. Sus letras, Cormorant Garamond (The Cormorant Project Authors) e Inter (The Inter Project
Authors), se distribuyen con la SIL Open Font License 1.1: https://openfontlicense.org
