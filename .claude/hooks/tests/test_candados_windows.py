"""Candados de la copia del alumno con los equivalentes de Windows.

`candado-pantalla` (no pelear la pantalla) y `candado-freno` (enviar solo con la cita del dueño) solo razonaban sobre
`open` y `osascript` de macOS. Aquí se prueban los lanzadores de Windows (start, cmd /c start, explorer, rundll32,
Start-Process, Invoke-Item, powershell -c, -EncodedCommand, navegadores, URIs) y los envíos de Windows (Send-MailMessage,
Outlook por COM, SmtpClient, curl.exe, irm/iwr, gog.exe), cada uno con su caso que debe pasar, y se comprueba que el
comportamiento de macOS sigue igual. Corre igual en Mac, Linux y Windows: `python -m unittest` desde .claude/hooks/tests.
"""
import base64
import importlib.util
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[3]
HOOKS = ROOT / '.claude/hooks'
PLANTILLA = ROOT / 'arbrain/empaquetado/plantillas/claude/hooks'
ORIGEN = PLANTILLA if PLANTILLA.is_dir() else HOOKS

sys.path.insert(0, str(ORIGEN))
import candados_comun as C  # noqa: E402


def cargar(archivo: str, alias: str):
    spec = importlib.util.spec_from_file_location(alias, ORIGEN / archivo)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


PANTALLA = cargar('candado-pantalla.py', 'candado_pantalla')
FRENO = cargar('candado-freno.py', 'candado_freno')
TEMPORAL = tempfile.TemporaryDirectory()
C.TMP = Path(TEMPORAL.name)


def tearDownModule():
    TEMPORAL.cleanup()


def codificar(codigo: str) -> str:
    return base64.b64encode(codigo.encode('utf-16-le')).decode()


class Pantalla(unittest.TestCase):
    def bloquea(self, cmd: str):
        r = PANTALLA.evaluar_cmd(cmd)
        self.assertIsNotNone(r, f'debía bloquear: {cmd}')
        self.assertIn('No pelear la pantalla', r)

    def permite(self, cmd: str):
        self.assertIsNone(PANTALLA.evaluar_cmd(cmd), f'debía permitir: {cmd}')

    def test_bucles_de_cmd(self):
        self.bloquea('for /l %i in (1,1,3) do start https://example.com')
        self.bloquea('cmd /c "for /l %i in (1,1,3) do start https://example.com"')
        self.bloquea('cmd.exe /c for %f in (a.pdf b.pdf) do explorer.exe %f')

    def test_bucles_de_powershell(self):
        self.bloquea('foreach ($u in $urls) { Start-Process $u }')
        self.bloquea('1..3 | ForEach-Object { Start-Process https://example.com }')
        self.bloquea('1..3 | % { explorer.exe https://example.com }')
        self.bloquea('while ($true) { Start-Process msedge https://example.com; Start-Sleep 5 }')
        self.bloquea('do { Invoke-Item .\\a.pdf } while ($i++ -lt 3)')
        self.bloquea('Get-ChildItem *.pdf | ForEach-Object { ii $_.FullName }')
        self.bloquea('foreach ($i in 1..2) { & "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" https://example.com }')
        self.bloquea('foreach ($i in 1..3) { C:\\Windows\\explorer.exe C:\\Users }')
        self.bloquea('1..3 | % { mailto:a@b.com }')
        self.bloquea('foreach ($i in 1..3) { ms-settings:display }')

    def test_powershell_c_y_encodedcommand(self):
        self.bloquea('powershell -NoProfile -Command "foreach ($u in 1..3) { Start-Process https://example.com }"')
        self.bloquea('pwsh -c "1..3 | % { Start-Process https://example.com }"')
        self.bloquea('powershell -NoProfile -EncodedCommand ' + codificar('foreach ($i in 1..3) { Start-Process https://example.com }'))
        self.bloquea('powershell.exe -enc ' + codificar('Start-Process https://a; Start-Process https://b; Start-Process https://c'))

    def test_bash_en_windows(self):
        self.bloquea('for i in 1 2 3; do start https://example.com; done')
        self.bloquea('while true; do explorer.exe https://example.com; sleep 2; done')
        self.bloquea('bash -c "for i in 1 2; do cmd /c start https://example.com; done"')

    def test_varias_veces_seguidas_o_con_espera(self):
        self.bloquea('explorer.exe https://a; rundll32 url.dll,FileProtocolHandler https://b; start mailto:a@b.com')
        self.bloquea('Start-Process https://a; Start-Sleep 2; Start-Process https://b')
        self.bloquea('start ms-settings:display & timeout /t 2 & start ms-settings:privacy')
        self.bloquea('msedge.exe https://a; sleep 1; chrome.exe https://b')
        self.bloquea('rundll32.exe url.dll,OpenURL https://a; Start-Sleep 1; saps https://b')

    def test_un_lanzador_suelto_pasa(self):
        for cmd in ('start https://example.com', 'cmd /c start https://example.com', 'explorer.exe C:\\Users',
                    'Start-Process https://example.com', 'msedge https://example.com', 'ii .\\a.pdf',
                    'rundll32 url.dll,FileProtocolHandler https://example.com', 'start ms-settings:display',
                    'powershell -c "Start-Process mailto:a@b.com"', 'Start-Process https://a; Start-Sleep 3',
                    'powershell -EncodedCommand ' + codificar('Start-Process https://example.com')):
            with self.subTest(cmd=cmd):
                self.permite(cmd)

    def test_segundo_plano_aunque_este_en_bucle(self):
        for cmd in ('for /l %i in (1,1,3) do start /min notepad',
                    'foreach ($i in 1..3) { Start-Process notepad -WindowStyle Hidden }',
                    'foreach ($i in 1..3) { Start-Process notepad -WindowStyle Minimized }',
                    'foreach ($i in 1..3) { Start-Process node -ArgumentList x.js -NoNewWindow }',
                    '1..3 | % { Start-Process -WindowStyle:Hidden -FilePath notepad }',
                    'for /l %i in (1,1,3) do start /b node server.js',
                    'foreach ($i in 1..3) { chrome --headless --dump-dom https://example.com }',
                    'while ($true) { rundll32 user32.dll,LockWorkStation; Start-Sleep 5 }'):
            with self.subTest(cmd=cmd):
                self.permite(cmd)

    def test_solo_menciona_el_comando(self):
        for cmd in ('foreach ($u in $urls) { Write-Host "Start-Process $u" }',
                    'Select-String -Pattern "Start-Process" a.ps1',
                    'grep -n "start " x.py', 'echo "explorer.exe https://example.com"',
                    'for /l %i in (1,1,3) do echo start https://example.com',
                    'foreach ($i in 1..3) { npm start }', 'for i in 1 2 3; do docker start web; done',
                    'foreach ($i in 1..3) { Write-Host $i }; Start-Process https://example.com'):
            with self.subTest(cmd=cmd):
                self.permite(cmd)

    def test_macos_sigue_igual(self):
        self.bloquea('while true; do open -a Foo; sleep 1; done')
        self.bloquea('for a in x y; do osascript -e \'tell application "Foo" to activate\'; done')
        self.bloquea('open -a A; sleep 1; open -a B')
        self.bloquea('osascript -e \'repeat 3 times\ntell application "Foo" to activate\nend repeat\'')
        self.permite('open -a Foo')
        self.permite('while true; do open -g -a Foo; sleep 1; done')
        self.permite('grep -n "open -a" x.sh')
        self.permite("echo 'open -a Foo'")

    def test_main_deniega_con_json_y_sale_en_0(self):
        entrada = json.dumps({'tool_name': 'Bash', 'tool_input': {'command': 'foreach ($u in 1..3) { Start-Process https://example.com }'}})
        salida = io.StringIO()
        with mock.patch.object(sys, 'stdin', io.StringIO(entrada)), mock.patch.object(sys, 'argv', ['candado-pantalla.py']), redirect_stdout(salida):
            self.assertEqual(PANTALLA.main(), 0)
        d = json.loads(salida.getvalue())['hookSpecificOutput']
        self.assertEqual(d['permissionDecision'], 'deny')
        self.assertIn('Start-Process -WindowStyle Minimized', d['permissionDecisionReason'])
        with mock.patch.object(sys, 'stdin', io.StringIO('{"tool_name":"Bash","tool_input":{"command":"start https://example.com"}}')), redirect_stdout(io.StringIO()) as limpia:
            self.assertEqual(PANTALLA.main(), 0)
        self.assertEqual(limpia.getvalue(), '')


class Freno(unittest.TestCase):
    CITA = 'mándalo a Luis ahora'

    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        cls.transcript = os.path.join(cls.dir.name, 't.jsonl')
        with open(cls.transcript, 'w', encoding='utf-8') as f:
            f.write(json.dumps({'type': 'user', 'message': {'role': 'user', 'content': cls.CITA}}, ensure_ascii=False) + '\n')

    @classmethod
    def tearDownClass(cls):
        cls.dir.cleanup()

    def evaluar(self, cmd: str):
        return FRENO.evaluar_bash({'tool_name': 'Bash', 'session_id': 'prueba-windows', 'transcript_path': self.transcript,
                                   'tool_input': {'command': cmd}})

    def bloquea(self, cmd: str):
        r = self.evaluar(cmd)
        self.assertIsNotNone(r, f'debía bloquear: {cmd}')
        self.assertIn('Freno de envíos', r)

    def permite(self, cmd: str):
        self.assertIsNone(self.evaluar(cmd), f'debía permitir: {cmd}')

    def test_envios_de_windows_sin_cita(self):
        for cmd in ('gog.exe gmail send --to a@b.com', 'C:\\tools\\gog.exe gmail send --to a@b.com',
                    '& "C:\\Tools\\gog.exe" gmail trash 123', 'cmd /c gog.exe gmail send --to a@b.com',
                    'curl.exe -X POST https://api.resend.com/emails -d @mail.json',
                    'Invoke-RestMethod -Uri https://api.resend.com/emails -Method Post -Body $b',
                    'irm https://api.resend.com/emails -Method Post', 'iwr -Uri https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
                    'Send-MailMessage -To a@b.com -From x@y.com -Subject s -SmtpServer smtp.example.com',
                    '$o = New-Object -ComObject Outlook.Application; $m = $o.CreateItem(0); $m.To = "a@b.com"; $m.Send()',
                    '(New-Object Net.Mail.SmtpClient("smtp.example.com")).Send($msg)',
                    'powershell -NoProfile -Command "Send-MailMessage -To a@b.com -From x@y.com -Subject s"',
                    'powershell -EncodedCommand ' + codificar('Send-MailMessage -To a@b.com -From x@y.com -Subject s'),
                    'pwsh -c "irm https://api.resend.com/emails -Method Post"'):
            with self.subTest(cmd=cmd):
                self.bloquea(cmd)

    def test_lo_que_no_envia_pasa(self):
        for cmd in ('Get-Content mail.txt | Select-String Send-MailMessage',
                    '$o = New-Object -ComObject Outlook.Application; $m = $o.CreateItem(0); $m.Display()',
                    'Invoke-RestMethod https://api.github.com/repos/x/y', 'curl.exe https://example.com',
                    'iwr https://example.com/a.zip -OutFile a.zip', 'gog.exe calendar list',
                    'echo "gog.exe gmail send"', 'Write-Host "Send-MailMessage es lo que no debo usar"'):
            with self.subTest(cmd=cmd):
                self.permite(cmd)

    def test_con_la_cita_del_dueno_pasa(self):
        self.permite(f'$env:CITA_DUENO = "{self.CITA}"; Send-MailMessage -To a@b.com -From x@y.com -Subject s')
        self.permite(f'$env:CITA_DUENO="{self.CITA}"; gog.exe gmail send --to a@b.com')
        self.permite(f'set "CITA_DUENO={self.CITA}" && gog.exe gmail send --to a@b.com')
        self.permite(f'CITA_DUENO="{self.CITA}" gog gmail send --to a@b.com')

    def test_cita_inventada_no_vale(self):
        self.bloquea('$env:CITA_DUENO = "envíalo a todos mis contactos"; Send-MailMessage -To a@b.com -From x@y.com -Subject s')
        self.bloquea('set "CITA_DUENO=envíalo a todos mis contactos" && gog.exe gmail send --to a@b.com')

    def test_macos_sigue_igual(self):
        self.bloquea('gog gmail send --to a@b.com')
        self.bloquea('curl -X POST https://api.resend.com/emails')
        self.bloquea('osascript -e \'tell application "Mail" to send theMessage\'')
        self.bloquea('gog drive share abc --to a@b.com')
        self.permite('gog gmail search "from:x"')
        self.permite('osascript -e \'tell application "Finder" to activate\'')
        self.permite('grep -n --send correo_86.py')


class Comun(unittest.TestCase):
    def test_nombre_base(self):
        for t, esperado in (('C:\\Windows\\explorer.exe', 'explorer'), ('C:/Tools/gog.EXE', 'gog'), ('/usr/bin/curl', 'curl'),
                            ('script.cmd', 'script'), ('correo_86.py', 'correo_86.py'), ('open', 'open')):
            self.assertEqual(C.nombre_base(t), esperado)

    def test_ruta_de_windows_conserva_las_contrabarras(self):
        self.assertEqual(C.segmentos_windows('C:\\Windows\\explorer.exe C:\\Users')[0], ['C:\\Windows\\explorer.exe', 'C:\\Users'])
        self.assertEqual(C.segmentos_windows('{ Start-Process x }'), [['{'], ['Start-Process', 'x'], ['}']])


if __name__ == '__main__':
    unittest.main()
