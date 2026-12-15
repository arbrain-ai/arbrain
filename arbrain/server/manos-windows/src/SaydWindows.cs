// SaydWindows: la voz del host en Windows (SAPI, System.Speech), con el mismo protocolo de tuberías que `sayd` en macOS
// (arbrain/server/src/live/speech.ts). C# 5, lo compila el csc.exe de .NET Framework 4.x.
//
//   entrada (JSON por líneas): {id, text, rate, marcas?, prioridad?} | {id, cancel:true}
//   salida (binaria): [id u32][largo u32][tasa u32][datos], todo little-endian
//     tasa > 1 → PCM de 16 bits mono a esa frecuencia; tasa 1 → marca de palabra (desde, largo, muestra);
//     tasa 0 con datos → mensaje de error (UTF-8); largo 0 → fin de la síntesis.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Speech.AudioFormat;
using System.Speech.Synthesis;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

class Trabajo {
  public uint Id; public string Texto; public int Ritmo; public bool Marcas; public volatile bool Cancelado;
}

class Tubo : Stream {
  readonly uint id;
  long escritos;
  public Tubo(uint id) { this.id = id; }
  public override void Write(byte[] b, int o, int n) {
    escritos += n;
    while (n > 0) { int t = Math.Min(n, 32768); SaydWindows.Marco(id, SaydWindows.TASA, b, o, t); o += t; n -= t; }
  }
  public override void Flush() { }
  // SAPI pregunta por la posición y el largo del flujo aunque el formato no lleve cabecera: se le contesta lo escrito.
  public override bool CanRead { get { return false; } }
  public override bool CanSeek { get { return true; } }
  public override bool CanWrite { get { return true; } }
  public override long Length { get { return escritos; } }
  public override long Position { get { return escritos; } set { } }
  public override int Read(byte[] b, int o, int n) { throw new NotSupportedException(); }
  public override long Seek(long o, SeekOrigin s) { return escritos; }
  public override void SetLength(long v) { }
}

static class SaydWindows {
  public const uint TASA = 22050;
  static Stream salida;
  static readonly object cerrojoSalida = new object();
  static readonly LinkedList<Trabajo> cola = new LinkedList<Trabajo>();
  static Trabajo actual;
  static SpeechSynthesizer voz;

  public static void Marco(uint id, uint tasa, byte[] datos, int desde, int largo) {
    var cab = new byte[12];
    BitConverter.GetBytes(id).CopyTo(cab, 0); BitConverter.GetBytes((uint)largo).CopyTo(cab, 4); BitConverter.GetBytes(tasa).CopyTo(cab, 8);
    lock (cerrojoSalida) {
      salida.Write(cab, 0, 12);
      if (largo > 0) salida.Write(datos, desde, largo);
      salida.Flush();
    }
  }

  static void Error(uint id, string mensaje) { var b = Encoding.UTF8.GetBytes(mensaje.Length > 200 ? mensaje.Substring(0, 200) : mensaje); Marco(id, 0, b, 0, b.Length); }

  // AVSpeechUtterance.rate 0.5 es el 1x del lector; la velocidad llega como 0.5 + (v - 1) * (0.115 / 0.75). SAPI escala 3^(r/10) de -10 a 10.
  public static int RitmoSapi(double rate) {
    double velocidad = 1 + (rate - 0.5) * (0.75 / 0.115);
    return Math.Max(-10, Math.Min(10, (int)Math.Round(10 * Math.Log(Math.Max(0.1, velocidad)) / Math.Log(3))));
  }

  static int Preferencia(VoiceInfo v) {
    string c = v.Culture.Name;
    if (c == "es-MX") return 0;
    if (c == "es-US") return 1;
    if (c == "es-CO") return 2;
    return 3;
  }

  static void ElegirVoz(SpeechSynthesizer s) {
    var voces = s.GetInstalledVoices().Where(v => v.Enabled).Select(v => v.VoiceInfo).ToList();
    string pedida = Environment.GetEnvironmentVariable("ARBRAIN_VOZ");
    VoiceInfo elegida = null;
    if (!string.IsNullOrEmpty(pedida)) elegida = voces.FirstOrDefault(v => v.Name.IndexOf(pedida, StringComparison.OrdinalIgnoreCase) >= 0);
    if (elegida == null) elegida = PorIdioma(voces, Environment.GetEnvironmentVariable("ARBRAIN_VOZ_IDIOMAS"));
    if (elegida == null) elegida = voces.Where(v => v.Culture.TwoLetterISOLanguageName == "es").OrderBy(Preferencia).FirstOrDefault();
    if (elegida != null) s.SelectVoice(elegida.Name);
  }

  static VoiceInfo PorIdioma(List<VoiceInfo> voces, string lista) {
    if (string.IsNullOrEmpty(lista)) return null;
    foreach (var crudo in lista.Split(',')) {
      string tag = crudo.Trim();
      if (tag.Length == 0) continue;
      var exacta = voces.FirstOrDefault(v => string.Equals(v.Culture.Name, tag, StringComparison.OrdinalIgnoreCase));
      if (exacta != null) return exacta;
      string lengua = tag.Split('-')[0];
      var misma = voces.FirstOrDefault(v => string.Equals(v.Culture.TwoLetterISOLanguageName, lengua, StringComparison.OrdinalIgnoreCase));
      if (misma != null) return misma;
    }
    return null;
  }

  static void Sintetizar(Trabajo t) {
    var fin = new ManualResetEvent(false);
    Exception fallo = null;
    var formato = new SpeechAudioFormatInfo((int)TASA, AudioBitsPerSample.Sixteen, AudioChannel.Mono);
    EventHandler<SpeakProgressEventArgs> progreso = delegate (object o, SpeakProgressEventArgs e) {
      if (!t.Marcas || t.Cancelado) return;
      var m = new byte[12];
      BitConverter.GetBytes((uint)e.CharacterPosition).CopyTo(m, 0);
      BitConverter.GetBytes((uint)e.CharacterCount).CopyTo(m, 4);
      BitConverter.GetBytes((uint)(e.AudioPosition.TotalSeconds * TASA)).CopyTo(m, 8);
      Marco(t.Id, 1, m, 0, 12);
    };
    EventHandler<SpeakCompletedEventArgs> completo = delegate (object o, SpeakCompletedEventArgs e) { fallo = e.Error; fin.Set(); };
    voz.Rate = t.Ritmo;
    voz.SetOutputToAudioStream(new Tubo(t.Id), formato);
    voz.SpeakProgress += progreso; voz.SpeakCompleted += completo;
    try {
      if (!t.Cancelado) { voz.SpeakAsync(t.Texto); fin.WaitOne(); }
    } finally { voz.SpeakProgress -= progreso; voz.SpeakCompleted -= completo; }
    if (t.Cancelado) return;
    if (fallo != null) Error(t.Id, fallo.Message); else Marco(t.Id, 0, null, 0, 0);
  }

  static void Atender() {
    voz = new SpeechSynthesizer();
    try { ElegirVoz(voz); } catch { }
    while (true) {
      Trabajo t;
      lock (cola) {
        while (cola.Count == 0) Monitor.Wait(cola);
        t = cola.First.Value; cola.RemoveFirst(); actual = t;
      }
      if (!t.Cancelado) {
        try { Sintetizar(t); } catch (Exception e) { if (!t.Cancelado) Error(t.Id, e.Message); }
      }
      lock (cola) actual = null;
    }
  }

  static void Cancelar(uint id) {
    lock (cola) {
      foreach (var t in cola) if (t.Id == id) t.Cancelado = true;
      if (actual != null && actual.Id == id) { actual.Cancelado = true; voz.SpeakAsyncCancelAll(); }
    }
  }

  static void Main() {
    salida = Console.OpenStandardOutput();
    var entrada = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    var json = new JavaScriptSerializer();
    var hilo = new Thread(Atender); hilo.IsBackground = true; hilo.Start();
    string linea;
    while ((linea = entrada.ReadLine()) != null) {
      if (linea.Trim().Length == 0) continue;
      uint id = 0;
      try {
        var p = json.Deserialize<Dictionary<string, object>>(linea);
        id = Convert.ToUInt32(p["id"]);
        if (p.ContainsKey("cancel")) { Cancelar(id); continue; }
        var t = new Trabajo {
          Id = id, Texto = Convert.ToString(p["text"]), Marcas = p.ContainsKey("marcas") && p["marcas"] is bool && (bool)p["marcas"],
          Ritmo = RitmoSapi(p.ContainsKey("rate") ? Convert.ToDouble(p["rate"], CultureInfo.InvariantCulture) : 0.5),
        };
        bool prioridad = p.ContainsKey("prioridad") && p["prioridad"] is bool && (bool)p["prioridad"];
        lock (cola) { if (prioridad) cola.AddFirst(t); else cola.AddLast(t); Monitor.Pulse(cola); }
      } catch (Exception e) { Error(id, "Pedido de voz inválido: " + e.Message); }
    }
  }
}
