// OcrWindows: OCR local con Windows.Media.Ocr (WinRT), el equivalente del OCR de Vision en macOS.
// Sin descargas: usa los idiomas con reconocimiento de texto que Windows ya trae. C# 5, como el resto del helper.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Text;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

static class OcrWin {
  // Sin AsTask ni AsRandomAccessStream: sus firmas apuntan a un ensamblado «Windows» unificado que solo trae el SDK, no Windows.
  // System.Runtime.WindowsRuntime.dll se referencia solo por Windows.Foundation.Rect, que los metadatos dejan interno.
  static T Esperar<T>(Windows.Foundation.IAsyncOperation<T> op) {
    var listo = new System.Threading.ManualResetEvent(false);
    op.Completed = delegate (Windows.Foundation.IAsyncOperation<T> o, Windows.Foundation.AsyncStatus s) { listo.Set(); };
    if (!listo.WaitOne(30000)) { op.Cancel(); throw new Exception("El OCR de Windows tardó más de 30 s."); }
    return op.GetResults();
  }

  static OcrEngine Motor(string idioma, out string tag) {
    var disponibles = OcrEngine.AvailableRecognizerLanguages;
    Language elegido = null;
    foreach (var prefijo in new[] { idioma, "es", "en" }) {
      if (string.IsNullOrEmpty(prefijo)) continue;
      elegido = disponibles.FirstOrDefault(l => l.LanguageTag.StartsWith(prefijo, StringComparison.OrdinalIgnoreCase));
      if (elegido != null) break;
    }
    var motor = elegido != null ? OcrEngine.TryCreateFromLanguage(elegido) : OcrEngine.TryCreateFromUserProfileLanguages();
    if (motor == null) throw new Exception("Windows no tiene ningún idioma con reconocimiento de texto (OCR) instalado. Instálalo en Configuración > Hora e idioma > Idioma > Agregar un idioma, y deja marcado \"Reconocimiento de texto\"; luego vuelve a intentar.");
    tag = motor.RecognizerLanguage.LanguageTag;
    return motor;
  }

  static Bitmap Escalar(Bitmap bmp, double k) {
    var res = new Bitmap(Math.Max(1, (int)(bmp.Width * k)), Math.Max(1, (int)(bmp.Height * k)), PixelFormat.Format32bppArgb);
    using (var g = Graphics.FromImage(res)) {
      g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
      g.DrawImage(bmp, new Rectangle(0, 0, res.Width, res.Height));
    }
    return res;
  }

  /// Lee el texto de la imagen. Cajas en píxeles de la imagen, con `centro` listo para clic: {texto, centro:[x,y], x, y, w, h}.
  public static Dictionary<string, object> Leer(Bitmap bmp, string idioma, string buscar) {
    string tag;
    var motor = Motor(idioma, out tag);
    int tope = (int)OcrEngine.MaxImageDimension;
    // El texto de interfaz (9 a 11 pt) sale mal a tamaño natural («2026» → «2826»): al doble, si cabe, el motor lo lee mejor.
    double k = Math.Min((double)tope / bmp.Width, (double)tope / bmp.Height);
    k = k >= 2.0 ? 2.0 : Math.Min(1.0, k);
    var lineas = new List<object>();
    using (var trabajo = k != 1.0 ? Escalar(bmp, k) : null)
    using (var ms = new MemoryStream())
    using (var flujo = new InMemoryRandomAccessStream()) {
      (trabajo ?? bmp).Save(ms, ImageFormat.Png);
      var escritor = new DataWriter(flujo);
      escritor.WriteBytes(ms.ToArray());
      Esperar(escritor.StoreAsync());
      escritor.DetachStream();
      flujo.Seek(0);
      var decoder = Esperar(BitmapDecoder.CreateAsync(flujo));
      using (var suave = Esperar(decoder.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Premultiplied))) {
        var res = Esperar(motor.RecognizeAsync(suave));
        foreach (var l in res.Lines) {
          if (string.IsNullOrWhiteSpace(l.Text)) continue;
          if (!string.IsNullOrEmpty(buscar) && l.Text.IndexOf(buscar, StringComparison.OrdinalIgnoreCase) < 0) continue;
          double x0 = double.MaxValue, y0 = double.MaxValue, x1 = 0, y1 = 0;
          foreach (var w in l.Words) {
            var r = w.BoundingRect;
            x0 = Math.Min(x0, r.X); y0 = Math.Min(y0, r.Y); x1 = Math.Max(x1, r.X + r.Width); y1 = Math.Max(y1, r.Y + r.Height);
          }
          int x = (int)Math.Round(x0 / k), y = (int)Math.Round(y0 / k), w2 = (int)Math.Round((x1 - x0) / k), h2 = (int)Math.Round((y1 - y0) / k);
          lineas.Add(new Dictionary<string, object> {
            { "texto", l.Text }, { "centro", new object[] { x + w2 / 2, y + h2 / 2 } }, { "x", x }, { "y", y }, { "w", w2 }, { "h", h2 },
          });
        }
      }
    }
    return new Dictionary<string, object> { { "textos", lineas }, { "idioma", tag } };
  }

  public static Dictionary<string, object> LeerArchivo(string ruta, string idioma, string buscar) {
    using (var bmp = new Bitmap(ruta)) return Leer(bmp, idioma, buscar);
  }

  /// Las líneas como las ve el modelo, el mismo formato de `ojos` en macOS: «texto» centro (x,y).
  public static string Resumen(object textos) {
    var sb = new StringBuilder();
    var lista = (List<object>)textos;
    foreach (Dictionary<string, object> t in lista.Take(80)) {
      var c = (object[])t["centro"];
      sb.Append("«").Append(t["texto"]).Append("» centro (").Append(c[0]).Append(',').Append(c[1]).Append(")\n");
    }
    return sb.ToString().TrimEnd('\n');
  }
}
