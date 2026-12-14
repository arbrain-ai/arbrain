# `llamada.json`: cada campo

Esquema `arbrain.llamada/v1`. Vive en `.claude/memory/project/mi-negocio/llamada.json`. Un caso completo inventado:
`ejemplo.json`. Lo arma `nuevo` con el método de fábrica; tú cambias lo que es del dueño y vuelves a correr `lienzo`.

Regla de los huecos: `___` dentro de una frase entre comillas es lo que el dueño llena **en vivo** con lo que le dijo
la persona («Estás en ___, quieres ___»). Esos se quedan. Un `___` en algo que es de su oferta (su precio, su garantía,
su primer paso) es un hueco que falta llenar, y `revisar` lo dice.

## Arriba

| Campo | Qué es |
|---|---|
| `oferta` | El nombre de su oferta (sale del título de `02-oferta.md`). Nombra la página: «La llamada de venta · <oferta>» |
| `fecha` | Cuándo se armó (AAAA-MM-DD) |
| `duracion` | Minutos de la llamada. Debe ser igual a la suma de los `min` de las fases (si no, aviso) |
| `ejemplo` | `true` solo en el ejemplo: la página dice «(ejemplo)» |
| `cabecera.notas` | Dos frases cortas que van junto al título (se escriben en mayúsculas) |

## `perfiles` (uno o dos)

Las fases de su avatar donde **cambian las preguntas**. Si son más de dos, son el mismo avatar en otra fase o su
marketing está trayendo a todos: se elige.

| Campo | Qué es |
|---|---|
| `nombre` | «A · <quién es, en 3 a 6 palabras>» |
| `detalle` | En qué punto está, en una línea |
| `le_vendes` | Qué le vendes a este perfil (la caja punteada de ANTES) |
| `marco` | Su variante del marco: por qué trabajar así le conviene a él |
| `preguntas` | 2 a 6 preguntas del punto A, entre comillas, en palabras de su cliente |

## `fases`

Las diez, con su clave: `antes`, `conexion`, `marco`, `punto_a`, `punto_b`, `chequeo`, `pitch`, `dudas`, `precio`,
`cobro`. Todas menos `antes` llevan `min` (minutos, número): el chip y el rango («7:00 – 20:00») salen de ahí. `antes`
lleva `seg`. `extra` (opcional) es la frase morada bajo el chip.

Una pregunta o un paso es `{"texto": "…", "nota": "…"}` (la nota va chica debajo). En `punto_b`, `"pausa": true` le
pone «PAUSA 5» al lado. Cada semáforo usa `verde` y `rojo`, y opcionalmente `verde_titulo` y `rojo_titulo`.

| Fase | Campos propios |
|---|---|
| `antes` | `lee` (qué lees antes, con «¿es A o B?» si hay dos perfiles), `nota` |
| `conexion` | `preguntas` (1 a 6) + semáforo |
| `marco` | `texto` (el marco dicho tal cual) + semáforo. Las variantes por perfil van en cada perfil |
| `punto_a` | `profundiza` (la caja punteada), `cajas` (exactamente 3: vehículo, interna, externa; `t` y `s`) + semáforo |
| `punto_b` | `preguntas` (1 a 6) + semáforo |
| `chequeo` | `preguntas` (1 a 4) + semáforo |
| `pitch` | `apertura`, `nota`, `pilares` (1 a 3; `t` nombre, `s` «me dijiste que ___ → qué resuelve»), `prueba` y `garantia` (`texto`, `nota`) |
| `dudas` | `preguntas` (1 a 4) + semáforo |
| `precio` | `escalones` (1 a 4; `n` el número grande, `texto` lo que dices), `entre` (lo que pasa entre un escalón y otro), `pregunta` |
| `cobro` | `pasos` (1 a 6), `bienvenida` |

## `paneles` (los costados)

| Campo | Qué es |
|---|---|
| `anota.campos` | Hasta seis casillas para anotar literal (motivo, su freno, su número, tiempo, dinero, quién decide) |
| `anota.nota` | La regla de abajo |
| `estrella.preguntas` | Seis preguntas para profundizar (`lab`, `q`) |
| `estrella.escalera` | Tres escalones de un ejemplo de su avatar: lo que te dice → el problema → el dolor real (`lab`, `q`) |
| `estrella.puentes` | Las dos preguntas que unen los escalones |
| `objeciones.lista` | Exactamente tres (`t`, `s`): precio, no confía en ti, no confía en sí |
| `objeciones.miedo`, `notas`, `limite` | La barra negra, las notas verdes y la nota roja de abajo |
| `nunca` | Lo que nunca se hace, separado con « · » |

## Al lado (no se dibuja)

`de_tu_oferta` y `de_tu_avatar`: lo que `nuevo` encontró en su `02-oferta.md`, su `avatar.md` y su
`voz-del-cliente.json` (objeciones oídas). Es tu material para adaptar las preguntas sin volver a preguntarle. Si él
cambia su oferta, se vuelve a leer la fuente: esto es una foto del día en que se armó.

## Lo que `revisar` exige y lo que pide

- **Errores (no dibuja):** falta el nombre de la oferta o una fase, perfiles fuera de 1 a 2, un perfil con menos de dos
  preguntas, listas fuera de rango, minutos que no son número, objeciones distintas de tres.
- **Faltan (dibuja igual, pero no está listo para una llamada):** lo que sigue igual que de fábrica y tiene que ser del
  dueño: perfiles, su caja, la escalera de la estrella polar, pilares, prueba, garantía, precio y bienvenida.
- **Avisos:** los minutos no suman la duración.
