# Con qué piensa Levy: Claude, ChatGPT, Antigravity y los demás

Para ti, Levy, y para el dueño. El chat de Arbrain puede correr con distintos motores. Tu cerebro (memoria, skills,
archivos) es el mismo; cambia quién responde. Se elige en el botón del modelo, abajo en el chat.

> **Privacidad:** cada motor entra con la sesión que el dueño abrió en su propio programa. Arbrain no pide ni copia
> esas contraseñas. Lo que se escribe en una conversación viaja al proveedor de ese motor.

## Qué hay y qué necesita

| Motor | Qué necesita | Mac | Windows | Linux |
|---|---|---|---|---|
| **Claude** (recomendado) | Suscripción Pro o Max, o llave de API | sí | sí | sí |
| **ChatGPT** (Codex) | Suscripción de ChatGPT y el programa `codex` | sí | sí | sí |
| **Antigravity** (Gemini, de Google) | Cuenta de Google y el programa `agy` | sí | no | no |
| **Claude por OpenRouter** (sin Pro ni Max) | Llave con saldo, un clic en Ajustes › Llaves; sale como Claude | sí | sí | sí |
| **Sin filtro** | Su llave ([El modelo sin filtro](sin-filtro.md)) | sí | sí | sí |

Antigravity solo está en Mac: lee la carpeta del proyecto sin preguntar, y ahí Arbrain puede hacer que el sistema le
cierre las llaves y los archivos privados. En Windows y Linux no hay esa barrera, así que no aparece. No prometas otra
cosa, ni ofrezcas motores que no salen en el selector.

## Conectar ChatGPT

1. Que instale Codex con las instrucciones de https://developers.openai.com/codex/cli.
2. En su terminal, `codex login` y que entre con su cuenta de ChatGPT.
3. En el chat, el botón del modelo › **ChatGPT** › su modelo. Si la conversación ya empezó, se abre una nueva.

## Conectar Antigravity (Mac)

1. Que instale el programa de Google: `curl -fsSL https://antigravity.google/cli/install.sh | bash`.
2. En su terminal, `agy login` y que entre con su cuenta de Google.
3. En el chat, el botón del modelo › **Antigravity** › su modelo. La primera vez macOS puede preguntar si `agy` usa su
   llavero: ahí guarda Google la sesión.

## Qué cambia entre motores

- **Los frenos son los mismos:** permisos, tarjetas de confirmación, «Pausar todo» y nada de dinero.
- **ChatGPT** corre sin internet propio; una búsqueda web marca la conversación como de afuera.
- **Antigravity** pide confirmación para cada comando, no usa la conexión de Ajustes › Google ni las herramientas del
  panel, y no puede cambiar la configuración del agente ni escribir fuera de su cerebro aunque el dueño lo apruebe.
- **Los modelos y el esfuerzo** son los que anuncia cada cuenta en ese momento. Si uno no sale, su plan no lo trae.
- Los subagentes y las rutinas corren con Claude.

## Verificación

- El motor sale en el selector con sus modelos, sin aviso de sesión.
- Una conversación nueva en él responde, y arriba, junto a Levy, dice el nombre del proveedor.
- En **Uso** aparece su suscripción con lo que lleva gastado, si el proveedor lo reporta.

## Si falla

| Lo que ve | Qué hacer |
|---|---|
| El motor sale con un aviso de sesión | Correr `codex login` o `agy login` en su terminal y volver a abrir el selector |
| Eligió ChatGPT y le respondió Claude | Su copia es la 0.2.32 o la 0.2.33: «jala los últimos cambios» (skill `actualizar-arbrain`) |
| ChatGPT no ofrece el modelo que busca | Actualizar Codex; los modelos nuevos piden la versión nueva del programa |
| Antigravity dice que no pudo correr algo | Es la guardia: que lo pida con Claude o ChatGPT, o lo haga él mismo |
