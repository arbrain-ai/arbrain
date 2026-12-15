#!/usr/bin/env python3
"""CANDADO 4 · NO PELEAR LA PANTALLA — PreToolUse (Bash). FALLA ABIERTO.

Origen: un relevo ejecutaba `open -b <app anterior>` cada vez que Arbrain quedaba al frente y le
quitaba la app a la persona cuando ella misma le daba clic. Regla: nunca un bucle que reactive apps.

Bloquea: traer ventanas al frente dentro de un bucle (while/for/until … do … done, `watch`,
AppleScript `repeat … end repeat`) o varias veces con `sleep` de por medio, o 3+ veces seguidas.
Traer al frente = `open` sin `-g` (incluye -a/-b), `osascript … activate|frontmost`.
En Windows: `start` / `cmd /c start`, `explorer.exe`, `rundll32 url.dll,FileProtocolHandler`, `Start-Process`,
`Invoke-Item`/`ii`, `powershell -c …`, un navegador (msedge, chrome, firefox…) y un URI suelto (`ms-settings:`,
`mailto:`), en bucles de bash, PowerShell (`foreach`, `%`, `while`, `do {}`) o cmd (`for … do`).
Permite: un `open` suelto, `open -g` (segundo plano) aunque esté en bucle, `start /min`, `start /b`,
`Start-Process -WindowStyle Hidden|Minimized`, un navegador `--headless`, y el texto que solo
menciona esos comandos (grep, echo entre comillas).
"""
# Anotaciones como texto: el python3 de Apple (3.9) no entiende `str | None` (23 oct 2026).
from __future__ import annotations
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import candados_comun as C  # noqa: E402

CANDADO = 'pantalla'
NAVEGADORES = {'msedge', 'chrome', 'firefox', 'brave', 'iexplore', 'opera', 'vivaldi', 'chromium'}
_NAV = '|'.join(sorted(NAVEGADORES))
CLAVES = re.compile(r'\bopen\b|osascript|\bstart\b|start-process|\bsaps\b|\bii\b|invoke-item|explorer|rundll32|ms-settings:|mailto:'
                    r'|microsoft-edge:|foreach-object|-e(?:nc|ncodedcommand|c)\b|' + _NAV, re.I)
PARECE_WINDOWS = re.compile(r'\.exe\b|\b[A-Za-z]:\\|\\\\|\bpowershell\b|\bpwsh\b|\bcmd\b|ms-settings:|mailto:|microsoft-edge:'
                            r'|\bstart\b|start-process|\bsaps\b|\bii\b|invoke-item|explorer|rundll32|foreach-object|\b(?:' + _NAV + r')\b', re.I)
INICIO_BUCLE = {'while', 'until', 'for'}
BUCLES_WINDOWS = {'foreach', 'for', 'while', 'until', 'do', 'foreach-object', '%'}
ESPERAS = {'sleep', 'start-sleep', 'timeout', 'pause'}
URI_SUELTO = re.compile(r'^(?:ms-[a-z0-9-]+|mailto|microsoft-edge):', re.I)
SEGUNDO_PLANO_WINDOWS = re.compile(r'(?:^|\s)/(?:min|b)\b|(?:^|\s)-w\w*[\s:=]+[\'"]?(?:hidden|minimized)\b|(?:^|\s)-nonew\w*', re.I)
RUNDLL_ABRE = re.compile(r'(?:url|ieframe)\.dll,\s*(?:fileprotocolhandler|openurl)|shell32(?:\.dll)?,\s*(?:shellexec_rundll|control_rundll)', re.I)
RAZON = ('No pelear la pantalla: este comando trae ventanas al frente {como}. Le roba el foco a tu dueño '
         'mientras trabaja. Usa `open -g` (segundo plano) o un `open` suelto (en Windows, `start /min` o '
         '`Start-Process -WindowStyle Minimized`), y arregla la causa en vez de reactivar apps en bucle.')


def comando(seg: list[str]) -> tuple[str, list[str]]:
    return C.programa(seg)


def roba_foco_windows(prog: str, args: list[str]) -> bool:
    p = prog.lower()
    texto = ' '.join(args)
    if URI_SUELTO.match(prog):
        return True
    if p in ('start', 'start-process', 'saps'):
        return not SEGUNDO_PLANO_WINDOWS.search(texto)
    if p in ('explorer', 'ii', 'invoke-item'):
        return True
    if p == 'rundll32':
        return bool(RUNDLL_ABRE.search(texto))
    if p in NAVEGADORES:
        return '--headless' not in texto.lower()
    return False


def roba_foco(seg: list[str]) -> bool:
    prog, args = comando(seg)
    if prog == 'open':
        cortas = [t for t in args if t.startswith('-') and not t.startswith('--')]
        return not any('g' in t[1:] for t in cortas)
    if prog == 'osascript':
        texto = ' '.join(args)
        return bool(re.search(r'\bactivate\b|\bfrontmost\b[^\n]*\btrue\b', texto, re.I))
    return roba_foco_windows(prog, args)


def applescript_en_bucle(seg: list[str]) -> bool:
    prog, args = comando(seg)
    if prog != 'osascript':
        return False
    texto = ' '.join(args)
    m = re.search(r'\brepeat\b(.*?)\bend\s+repeat\b', texto, re.I | re.S)
    return bool(m and re.search(r'\bactivate\b|frontmost', m.group(1), re.I))


def evaluar_cmd(cmd: str) -> str | None:
    if not isinstance(cmd, str) or not CLAVES.search(cmd):
        return None
    try:
        segs = C.segmentos_windows(cmd) if PARECE_WINDOWS.search(cmd) else C.segmentos(cmd)
    except ValueError:
        return None  # falla abierto
    profundidad, robos, robos_en_bucle, hay_sleep = 0, 0, 0, False
    llaves: list[bool] = []  # una por "{" abierta: ¿es el cuerpo de un bucle de PowerShell?
    por_abrir, for_cmd = False, False
    for seg in segs:
        if seg == ['{']:
            llaves.append(por_abrir)
            por_abrir = False
            continue
        if seg == ['}']:
            if llaves:
                llaves.pop()
            continue
        palabra = seg[0] if seg else ''
        if palabra in INICIO_BUCLE:
            profundidad += 1
            for_cmd = for_cmd or (palabra == 'for' and any(t.startswith('%') for t in seg))
        prog, args = comando(seg)
        if prog == 'watch' and roba_foco([a for a in args if not a.startswith('-') and not a.isdigit()]):
            return RAZON.format(como='con `watch`, una y otra vez')
        if applescript_en_bucle(seg):
            return RAZON.format(como='dentro de un `repeat` de AppleScript')
        if prog == 'sleep' or (seg and C.nombre_base(seg[0]).lower() in ESPERAS):
            hay_sleep = True
        if roba_foco(seg):
            robos += 1
            if profundidad > 0 or any(llaves):
                robos_en_bucle += 1
        if palabra.lower() in BUCLES_WINDOWS:
            por_abrir = True
        if for_cmd and palabra == 'do':
            profundidad, for_cmd = max(0, profundidad - 1), False
        if 'done' in seg:
            profundidad = max(0, profundidad - seg.count('done'))
    if robos_en_bucle:
        return RAZON.format(como='dentro de un bucle')
    if robos >= 2 and hay_sleep:
        return RAZON.format(como='varias veces con `sleep` de por medio')
    if robos >= 3:
        return RAZON.format(como=f'{robos} veces seguidas')
    return None


def main() -> int:
    raw = sys.stdin.read()
    try:
        payload = C.leer_payload(raw)
        args = payload.get('tool_input') or {}
        r = evaluar_cmd(args.get('command', '') if isinstance(args, dict) else '')
    except Exception as e:  # FALLA ABIERTO
        C.registrar(CANDADO, 'error', error=repr(e)[:300])
        return 0
    if r:
        C.registrar(CANDADO, 'bloqueado', razon=r[:200])
        return C.denegar(r)
    return 0


if __name__ == '__main__':
    sys.exit(main())
