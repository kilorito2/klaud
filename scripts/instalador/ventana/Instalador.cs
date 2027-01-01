// La ventana del instalador. Por dentro corre el de siempre (NSIS) en silencio; acá se elige cómo
// queda Klaud y se ve el avance. Se compila con el csc.exe que trae Windows: por eso es C# 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;
using Microsoft.Win32;
using IO = System.IO.Path;
using Trazo = System.Windows.Shapes.Path;

[assembly: AssemblyTitle("Instalador de Klaud")]
[assembly: AssemblyProduct("Klaud")]

class Rect5 { public string Color; public double X, Y, W, H; }
class Paso { public string Pose; public int Ms; public double Dx, Dy; public int Delante, Atras; }

// Mini Claude: los mismos dibujos y gestos que en la app, exportados al armar el instalador.
class Mini : FrameworkElement {
  static readonly Dictionary<string, List<Rect5>> poses = new Dictionary<string, List<Rect5>>();
  static readonly Dictionary<string, List<Paso>> gestos = new Dictionary<string, List<Paso>>();
  static readonly List<List<Rect5>> extras = new List<List<Rect5>>();
  static readonly Dictionary<string, Brush> pinceles = new Dictionary<string, Brush>();
  public static readonly List<string[]> Conjuntos = new List<string[]>(); // nombre, ajustes en JSON
  readonly DispatcherTimer reloj = new DispatcherTimer(DispatcherPriority.Render);
  List<Paso> pasos; int i; bool repite; string cuerpo = "#d97757";
  public int Ropa; public Action AlTerminar;

  static List<Rect5> Leer(string texto) {
    var lista = new List<Rect5>();
    foreach (var uno in texto.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries)) {
      var p = uno.Split(','); lista.Add(new Rect5 { Color = p[0], X = N(p[1]), Y = N(p[2]), W = N(p[3]), H = N(p[4]) });
    }
    return lista;
  }
  static double N(string s) { return double.Parse(s, CultureInfo.InvariantCulture); }
  public static void Cargar(string texto) {
    foreach (var linea in texto.Split('\n')) {
      var p = linea.Split('\t');
      if (p[0] == "pose") poses[p[1] + " " + p[2]] = Leer(p[3]);
      else if (p[0] == "extra") extras.Add(Leer(p[1]));
      else if (p[0] == "ropa") Conjuntos.Add(new[] { p[1], p[2] });
      else if (p[0] == "gesto") gestos[p[1]] = p[2].Split(';').Select(x => { var q = x.Split(','); return new Paso { Pose = q[0], Ms = int.Parse(q[1]), Dx = N(q[2]), Dy = N(q[3]), Delante = int.Parse(q[4]), Atras = int.Parse(q[5]) }; }).ToList();
    }
  }
  public Mini() {
    reloj.Tick += (s, e) => { i++; if (i < pasos.Count) { Mostrar(); return; } if (repite) { i = 0; Mostrar(); return; } reloj.Stop(); pasos = null; InvalidateVisual(); var f = AlTerminar; if (f != null) f(); };
    RenderOptions.SetEdgeMode(this, EdgeMode.Aliased);
    Cursor = Cursors.Hand;
  }
  public string Cuerpo { set { cuerpo = value; InvalidateVisual(); } }
  public void Hacer(string gesto, bool siempre = false) {
    pasos = gestos[gesto]; i = 0; repite = siempre;
    // Con las animaciones de Windows apagadas queda en una sola pose.
    if (!SystemParameters.ClientAreaAnimation) { i = gesto == "arbusto" ? pasos.FindIndex(p => p.Pose == "") + 1 : 0; reloj.Stop(); InvalidateVisual(); return; }
    Mostrar();
  }
  void Mostrar() { reloj.Interval = TimeSpan.FromMilliseconds(pasos[i].Ms); reloj.Stop(); reloj.Start(); InvalidateVisual(); }
  Brush Pincel(string c) {
    if (c == "cuerpo") c = cuerpo; else if (c == "ojo") c = "#1c1210"; else if (c == "compu") c = "#8b8b89";
    else if (c == "sombra") { var b = (Color)ColorConverter.ConvertFromString(cuerpo); c = string.Format("#{0:x2}{1:x2}{2:x2}", (int)(b.R * .87), (int)(b.G * .87), (int)(b.B * .87)); }
    Brush p; if (pinceles.TryGetValue(c, out p)) return p;
    var css = c.Length == 9 ? "#" + c.Substring(7) + c.Substring(1, 6) : c; // CSS pone la transparencia al final; WPF, al principio
    p = new SolidColorBrush((Color)ColorConverter.ConvertFromString(css)); p.Freeze(); pinceles[c] = p; return p;
  }
  protected override void OnRender(DrawingContext d) {
    var k = ActualHeight / 19.5; var paso = pasos == null ? null : pasos[i];
    d.DrawRectangle(Brushes.Transparent, null, new Rect(0, 0, ActualWidth, ActualHeight)); // para que se pueda tocar
    d.PushTransform(new ScaleTransform(k, k));
    Action<List<Rect5>> dibujar = l => { foreach (var r in l) d.DrawRectangle(Pincel(r.Color), null, new Rect(r.X, r.Y, r.W, r.H)); };
    if (paso != null) { d.PushTransform(new TranslateTransform(paso.Dx, paso.Dy)); if (paso.Atras >= 0) dibujar(extras[paso.Atras]); }
    var pose = paso == null ? "frente" : paso.Pose;
    if (pose != "") dibujar(poses[Ropa + " " + pose]);
    if (paso != null) { if (paso.Delante >= 0) dibujar(extras[paso.Delante]); d.Pop(); }
    d.Pop();
  }
}

class Instalador : Window {
  static readonly Dictionary<string, string> ficha = new Dictionary<string, string>();
  static readonly string[] COLORES = { "#d97757", "#5f9fe0", "#6fbf73", "#a884e0", "#f08ab5", "#e8c04a", "#9aa3ad", "#3d4150" };
  static readonly string[][] FONDOS = { new[] { "ninguno", "Sin fondo", "No wallpaper" }, new[] { "bloques", "Mundo de bloques", "Block world" }, new[] { "aurora", "Aurora", "Aurora" }, new[] { "estrellas", "Estrellas", "Stars" }, new[] { "lluvia", "Lluvia", "Rain" }, new[] { "atardecer", "Atardecer", "Sunset" }, new[] { "oceano", "Océano", "Ocean" }, new[] { "bosque", "Bosque", "Forest" }, new[] { "noche", "Noche violeta", "Violet night" } };
  static bool es = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "es";
  static string T(string a, string b) { return es ? a : b; }
  static Brush B(string c) { var p = new SolidColorBrush((Color)ColorConverter.ConvertFromString(c)); p.Freeze(); return p; }
  static Stream Recurso(string n) { return Assembly.GetExecutingAssembly().GetManifestResourceStream(n); }
  static string Texto(string n) { using (var r = new StreamReader(Recurso(n), Encoding.UTF8)) return r.ReadToEnd(); }
  static byte[] Bytes(string n) { using (var r = Recurso(n)) using (var m = new MemoryStream()) { r.CopyTo(m); return m.ToArray(); } }

  readonly string taller = IO.Combine(IO.GetTempPath(), "klaud-" + Guid.NewGuid().ToString("N").Substring(0, 10));
  readonly string[] argumentos;
  readonly FontFamily bloques;
  readonly Mini mini = new Mini { Width = 224, Height = 156 };
  readonly Image fondoA = new Image { Stretch = Stretch.UniformToFill }, fondoB = new Image { Stretch = Stretch.UniformToFill };
  readonly Grid panel = new Grid { Margin = new Thickness(36, 22, 36, 26) };
  readonly TextBlock titulo, bajada;
  readonly string carpetaDatos;
  int ropa = 0, color = 0, fondo = 0, saludo = 0;
  bool tocoRopa, tocoColor, tocoFondo, tocoInicio, conWindows = true, trabajando;
  string programa;

  Instalador(string[] args) {
    argumentos = args;
    Directory.CreateDirectory(taller);
    foreach (var p in new[] { "400", "700" }) File.WriteAllBytes(IO.Combine(taller, "bloques-" + p + ".ttf"), Bytes("bloques-" + p));
    bloques = new FontFamily(new Uri(taller + "\\"), "./#" + ficha["letra"]);
    carpetaDatos = IO.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), ficha["datos"]);
    if (YaApagado()) conWindows = false;
    Title = T("Instalar ", "Install ") + ficha["producto"];
    Width = 880; Height = 600; WindowStyle = WindowStyle.None; AllowsTransparency = true; Background = Brushes.Transparent; ResizeMode = ResizeMode.CanMinimize;
    WindowStartupLocation = WindowStartupLocation.CenterScreen; FontFamily = new FontFamily("Segoe UI Variable Text, Segoe UI"); Foreground = B("#fff8f1"); UseLayoutRounding = true;
    Icon = BitmapFrame.Create(Recurso("icono"), BitmapCreateOptions.None, BitmapCacheOption.OnLoad);

    var escena = new Grid { Height = 318, VerticalAlignment = VerticalAlignment.Top, ClipToBounds = true, Background = B("#6b2f20") };
    escena.Children.Add(fondoA); escena.Children.Add(fondoB);
    titulo = new TextBlock { Text = ficha["producto"], FontFamily = bloques, FontWeight = FontWeights.Bold, FontSize = ficha["producto"].Length > 6 ? 66 : 92, Effect = new DropShadowEffect { BlurRadius = 0, ShadowDepth = 6, Direction = 315, Opacity = .38, Color = Colors.Black } };
    bajada = new TextBlock { Text = T("Tu Claude, a tu manera", "Your Claude, your way"), FontFamily = bloques, FontSize = 24, Margin = new Thickness(2, 6, 0, 0), TextWrapping = TextWrapping.Wrap, Effect = new DropShadowEffect { BlurRadius = 0, ShadowDepth = 2.5, Direction = 315, Opacity = .45, Color = Colors.Black } };
    var letras = new StackPanel { Margin = new Thickness(44, 74, 0, 0), Width = 430, HorizontalAlignment = HorizontalAlignment.Left }; letras.Children.Add(titulo); letras.Children.Add(bajada);
    escena.Children.Add(letras);
    mini.HorizontalAlignment = HorizontalAlignment.Right; mini.VerticalAlignment = VerticalAlignment.Bottom; mini.Margin = new Thickness(0, 0, 110, 0);
    mini.ToolTip = T("Tocame", "Tap me"); AutomationProperties.SetName(mini, "Mini Claude");
    mini.MouseLeftButtonDown += (s, e) => { e.Handled = true; if (!trabajando) Saludar(); };
    escena.Children.Add(mini);
    var barra = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, 12, 12, 0) };
    barra.Children.Add(Chico("M0,5 L10,5", T("Minimizar", "Minimize"), () => WindowState = WindowState.Minimized));
    barra.Children.Add(Chico("M0,0 L10,10 M10,0 L0,10", T("Cerrar", "Close"), Close));
    escena.Children.Add(barra);

    var todo = new Grid { Background = B("#1f1e1c") }; todo.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); todo.RowDefinitions.Add(new RowDefinition());
    todo.Children.Add(escena); Grid.SetRow(panel, 1); todo.Children.Add(panel);
    todo.Clip = new RectangleGeometry(new Rect(0, 0, 856, 576), 22, 22);
    Content = new Border { Margin = new Thickness(12), CornerRadius = new CornerRadius(22), Background = B("#1f1e1c"), Child = todo, Effect = new DropShadowEffect { BlurRadius = 22, ShadowDepth = 2, Opacity = .45 } };
    MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) DragMove(); };
    KeyDown += (s, e) => { if (e.Key == Key.Escape) Close(); };
    Closing += (s, e) => { if (trabajando) e.Cancel = true; };
    Closed += (s, e) => { try { Directory.Delete(taller, true); } catch { } };
    mini.AlTerminar = () => { };
    Elegir();
    Loaded += (s, e) => mini.Hacer("saludar");
  }

  void Saludar() { var g = new[] { "saludar", "saltar", "querer", "bailar", "festejar", "arbusto" }; mini.Hacer(g[saludo++ % g.Length]); }

  /* ---------- Piezas ---------- */

  static ControlTemplate Plantilla(string tipo, string xaml) {
    return (ControlTemplate)XamlReader.Parse("<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml' TargetType='" + tipo + "'>" + xaml + "</ControlTemplate>");
  }
  static readonly string FOCO = "<Trigger Property='IsKeyboardFocused' Value='True'><Setter TargetName='f' Property='BorderBrush' Value='#8ec5ff'/></Trigger>";
  Button Chico(string dibujo, string nombre, Action accion) {
    var b = new Button { Width = 34, Height = 34, Margin = new Thickness(2, 0, 0, 0), ToolTip = nombre, Cursor = Cursors.Hand, FocusVisualStyle = null,
      Content = new Trazo { Data = Geometry.Parse(dibujo), Stroke = Brushes.White, StrokeThickness = 1.6, Width = 10, Height = 10 },
      Template = Plantilla("Button", "<Border x:Name='f' CornerRadius='9' Background='#30000000' BorderBrush='Transparent' BorderThickness='2'><ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/></Border><ControlTemplate.Triggers><Trigger Property='IsMouseOver' Value='True'><Setter TargetName='f' Property='Background' Value='#70000000'/></Trigger>" + FOCO + "</ControlTemplate.Triggers>") };
    AutomationProperties.SetName(b, nombre); b.Click += (s, e) => accion(); return b;
  }
  Button Grande(string texto, Action accion, bool principal = true) {
    var b = new Button { Content = texto, FontFamily = bloques, FontSize = 22, Foreground = principal ? B("#fff8f1") : B("#d8d2c8"), Cursor = Cursors.Hand, FocusVisualStyle = null, MinWidth = 168, Height = 52, IsDefault = principal, RenderTransformOrigin = new Point(.5, .5),
      Template = Plantilla("Button", "<Border x:Name='f' CornerRadius='14' Padding='26,0' Background='" + (principal ? "#dd6a48" : "#33312d") + "' BorderBrush='Transparent' BorderThickness='2'><ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/></Border><ControlTemplate.Triggers><Trigger Property='IsMouseOver' Value='True'><Setter TargetName='f' Property='Background' Value='" + (principal ? "#e87b5a" : "#413e39") + "'/></Trigger>" + FOCO + "</ControlTemplate.Triggers>") };
    var escala = new ScaleTransform(1, 1); b.RenderTransform = escala;
    b.PreviewMouseLeftButtonDown += (s, e) => { escala.ScaleX = escala.ScaleY = .97; }; b.PreviewMouseLeftButtonUp += (s, e) => { escala.ScaleX = escala.ScaleY = 1; }; b.MouseLeave += (s, e) => { escala.ScaleX = escala.ScaleY = 1; };
    b.Click += (s, e) => accion(); return b;
  }
  // Fichas redondas de las que se elige una.
  Panel Fichas(string grupo, int cuantas, Func<int, Brush> relleno, Func<int, string> nombre, int elegida, double lado, Action<int> alElegir) {
    var fila = new WrapPanel();
    for (var n = 0; n < cuantas; n++) { var k = n;
      var r = new RadioButton { GroupName = grupo, Width = lado, Height = 32, Margin = new Thickness(0, 0, 8, 0), Background = relleno(k), IsChecked = k == elegida, ToolTip = nombre(k), Cursor = Cursors.Hand, FocusVisualStyle = null,
        Template = Plantilla("RadioButton", "<Border x:Name='f' CornerRadius='10' BorderBrush='#00000000' BorderThickness='2' Padding='2'><Border CornerRadius='7' Background='{TemplateBinding Background}' BorderBrush='#30ffffff' BorderThickness='1'/></Border><ControlTemplate.Triggers><Trigger Property='IsMouseOver' Value='True'><Setter TargetName='f' Property='BorderBrush' Value='#70fff8f1'/></Trigger><Trigger Property='IsChecked' Value='True'><Setter TargetName='f' Property='BorderBrush' Value='#fff8f1'/></Trigger>" + FOCO + "</ControlTemplate.Triggers>") };
      AutomationProperties.SetName(r, nombre(k)); r.Checked += (s, e) => alElegir(k); fila.Children.Add(r); }
    return fila;
  }
  TextBlock Rotulo(string t) { return new TextBlock { Text = t, FontSize = 13, Foreground = B("#b5aea3"), Margin = new Thickness(0, 0, 0, 7) }; }
  BitmapImage Foto(int n) { var i = new BitmapImage(); i.BeginInit(); i.CacheOption = BitmapCacheOption.OnLoad; i.StreamSource = Recurso("fondo-" + FONDOS[n][0]); i.EndInit(); i.Freeze(); return i; }
  static void Aparecer(UIElement e, double ms) { e.BeginAnimation(OpacityProperty, SystemParameters.ClientAreaAnimation ? new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(ms)) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } } : null); }
  void PonerFondo(int n) { fondo = n; fondoA.Source = fondoB.Source; fondoB.Source = n == 0 ? null : Foto(n); if (n == 0) fondoA.Source = null; else Aparecer(fondoB, 260); }

  /* ---------- Pasos ---------- */

  void Elegir() {
    trabajando = false; panel.Children.Clear();
    panel.ColumnDefinitions.Clear(); panel.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(372) }); panel.ColumnDefinitions.Add(new ColumnDefinition());
    var izquierda = new StackPanel();
    izquierda.Children.Add(Rotulo(T("Vestí a mini Claude", "Dress up mini Claude")));
    var cual = new TextBlock { FontFamily = bloques, FontSize = 21, Width = 190, TextAlignment = TextAlignment.Center, VerticalAlignment = VerticalAlignment.Center, Text = Nombre(ropa) };
    AutomationProperties.SetLiveSetting(cual, AutomationLiveSetting.Polite);
    Action<int> pasar = d => { ropa = (ropa + d + Mini.Conjuntos.Count) % Mini.Conjuntos.Count; mini.Ropa = ropa; tocoRopa = true; cual.Text = Nombre(ropa); mini.Hacer("festejito"); };
    var fila = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 16) };
    fila.Children.Add(Chico("M7,0 L2,5 L7,10", T("Anterior", "Previous"), () => pasar(-1))); fila.Children.Add(cual); fila.Children.Add(Chico("M3,0 L8,5 L3,10", T("Siguiente", "Next"), () => pasar(1)));
    izquierda.Children.Add(fila);
    izquierda.Children.Add(Rotulo(T("Su color", "Its color")));
    var nombres = es ? new[] { "Naranja", "Celeste", "Verde", "Violeta", "Rosa", "Amarillo", "Gris", "Oscuro" } : new[] { "Orange", "Blue", "Green", "Purple", "Pink", "Yellow", "Gray", "Dark" };
    izquierda.Children.Add(Fichas("color", COLORES.Length, k => B(COLORES[k]), k => nombres[k], color, 32, k => { color = k; tocoColor = true; mini.Cuerpo = COLORES[k]; mini.Hacer("festejito"); }));
    panel.Children.Add(izquierda);

    var derecha = new StackPanel(); Grid.SetColumn(derecha, 1);
    var queFondo = Rotulo(""); Action decir = () => queFondo.Text = T("El fondo de pantalla: ", "Wallpaper: ") + FONDOS[fondo][es ? 1 : 2]; decir(); derecha.Children.Add(queFondo);
    derecha.Children.Add(Fichas("fondo", FONDOS.Length, k => k == 0 ? B("#2b2a27") : new ImageBrush(Foto(k)) { Stretch = Stretch.UniformToFill }, k => FONDOS[k][es ? 1 : 2], fondo, 36, k => { PonerFondo(k); tocoFondo = true; decir(); }));
    derecha.Children.Add(new TextBlock { Text = T("Después podés poner una foto, un GIF o un video tuyo.", "Later you can use your own photo, GIF or video."), FontSize = 12.5, Foreground = B("#8f887d"), Margin = new Thickness(0, 9, 0, 14), TextWrapping = TextWrapping.Wrap });
    if (ficha["inicio"] == "1") {
      var caja = new CheckBox { IsChecked = conWindows, Content = T("Abrir Klaud cuando prendo la PC", "Open Klaud when I start my PC"), Foreground = B("#e9e3d9"), FontSize = 14, Cursor = Cursors.Hand, FocusVisualStyle = null,
        Template = Plantilla("CheckBox", "<StackPanel Orientation='Horizontal' Background='Transparent'><Border x:Name='f' Width='20' Height='20' CornerRadius='6' Background='#33312d' BorderBrush='#6b655c' BorderThickness='1.5'><Path x:Name='v' Data='M3,8 L7,12 L14,4' Stroke='#fff8f1' StrokeThickness='2.2' Visibility='Hidden'/></Border><ContentPresenter Margin='10,0,0,0' VerticalAlignment='Center'/></StackPanel><ControlTemplate.Triggers><Trigger Property='IsChecked' Value='True'><Setter TargetName='v' Property='Visibility' Value='Visible'/><Setter TargetName='f' Property='Background' Value='#dd6a48'/><Setter TargetName='f' Property='BorderBrush' Value='#dd6a48'/></Trigger>" + FOCO + "</ControlTemplate.Triggers>") };
      caja.Click += (s, e) => { conWindows = caja.IsChecked == true; tocoInicio = true; }; derecha.Children.Add(caja);
    }
    panel.Children.Add(derecha);
    var pie = new DockPanel { VerticalAlignment = VerticalAlignment.Bottom, LastChildFill = true }; Grid.SetColumnSpan(pie, 2);
    var instalar = Grande(T("Instalar", "Install"), Instalar); DockPanel.SetDock(instalar, Dock.Right); pie.Children.Add(instalar);
    pie.Children.Add(new TextBlock { VerticalAlignment = VerticalAlignment.Center, FontSize = 12.5, Foreground = B("#8f887d"), TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 24, 0),
      Text = HayDatos() ? T("Ya usabas la app: tus chats quedan como están, y solo cambia lo que elijas acá.", "You already have data: your chats stay as they are, and only what you pick here changes.") : T("Fase temprana: puede tener errores. Ocupa unos ", "Early version: it may have bugs. It takes about ") + (long.Parse(ficha["tamano"]) / 1000000) + " MB." });
    panel.Children.Add(pie); instalar.Loaded += (s, e) => instalar.Focus(); Aparecer(panel, 200);
  }
  static string Nombre(int n) { var x = Mini.Conjuntos[n][0].Split('/'); return es ? x[0] : x[1]; }
  // Si ya lo tenías apagado, la casilla aparece apagada.
  bool YaApagado() { try { return System.Text.RegularExpressions.Regex.IsMatch(File.ReadAllText(IO.Combine(carpetaDatos, "datos", "ajustes.json")), "\"ejecutarAlInicio\"\\s*:\\s*false"); } catch { return false; } }
  bool HayDatos() { return File.Exists(IO.Combine(carpetaDatos, "datos", "ajustes.json")); }

  // La app lee esto una sola vez, al abrirse: comprueba cada valor y borra el archivo.
  void GuardarEleccion() {
    var nueva = !HayDatos(); var partes = new List<string>();
    if (tocoRopa) partes.Add(Mini.Conjuntos[ropa][1]);
    if (tocoColor) partes.Add("\"miniColor\":\"" + COLORES[color] + "\"");
    if (tocoFondo) partes.Add("\"fondo\":\"" + FONDOS[fondo][0] + "\"");
    if (ficha["inicio"] == "1" && (nueva || tocoInicio)) partes.Add("\"ejecutarAlInicio\":" + (conWindows ? "true" : "false"));
    partes.RemoveAll(p => p == ""); if (partes.Count == 0) return;
    Directory.CreateDirectory(carpetaDatos); File.WriteAllText(IO.Combine(carpetaDatos, "eleccion-instalador.json"), "{" + string.Join(",", partes) + "}");
  }

  void Instalar() {
    trabajando = true; panel.Children.Clear(); panel.ColumnDefinitions.Clear(); mini.Hacer("compu", true); bajada.Text = T("Acomodando todo…", "Setting things up…");
    var caja = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
    var cuanto = new TextBlock { FontFamily = bloques, FontSize = 46, HorizontalAlignment = HorizontalAlignment.Center, Text = "0 %" };
    var cuadros = new UniformGrid { Rows = 1, Height = 26, Margin = new Thickness(0, 16, 0, 16) }; const int CUANTOS = 32;
    for (var n = 0; n < CUANTOS; n++) cuadros.Children.Add(new Rectangle { Fill = B("#33312d"), Margin = new Thickness(2, 0, 2, 0) });
    var que = new TextBlock { HorizontalAlignment = HorizontalAlignment.Center, FontSize = 14, Foreground = B("#b5aea3"), Text = T("Preparando…", "Getting ready…") }; AutomationProperties.SetLiveSetting(que, AutomationLiveSetting.Polite);
    caja.Children.Add(cuanto); caja.Children.Add(cuadros); caja.Children.Add(que); panel.Children.Add(caja); Aparecer(panel, 200);
    Action<double> avance = p => { cuanto.Text = (int)(p * 100) + " %"; for (var n = 0; n < CUANTOS; n++) ((Rectangle)cuadros.Children[n]).Fill = n < Math.Round(p * CUANTOS) ? B("#dd6a48") : B("#33312d"); que.Text = p < .5 ? T("Abriendo la caja…", "Unpacking…") : p < 1 ? T("Copiando los archivos…", "Copying files…") : T("Listo", "Done"); };
    new Thread(() => {
      string error = null;
      try { Correr(p => Dispatcher.BeginInvoke(avance, p)); GuardarEleccion(); programa = Encontrar(); if (programa == null) throw new Exception(T("No encontré el programa instalado.", "I couldn't find the installed app.")); } catch (Exception e) { error = e.Message; }
      Dispatcher.BeginInvoke((Action)(() => { trabajando = false; if (error == null) { avance(1); Terminar(); } else Fallar(error); }));
    }) { IsBackground = true }.Start();
  }

  void Correr(Action<double> avisar) {
    var exe = IO.Combine(taller, "instalar.exe");
    using (var de = Recurso("paquete")) using (var a = File.Create(exe)) de.CopyTo(a);
    using (var h = SHA512.Create()) using (var f = File.OpenRead(exe)) if (Convert.ToBase64String(h.ComputeHash(f)) != ficha["huella"]) throw new Exception(T("El instalador está dañado. Volvé a descargarlo.", "The installer is damaged. Download it again."));
    var destino = argumentos.FirstOrDefault(a => a.StartsWith("--destino="));
    var carpeta = destino != null ? destino.Substring(10) : IO.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", ficha["datos"] == "rusty" ? "rusty" : "rusty-api");
    var desde = DateTime.UtcNow.AddSeconds(-1); var total = double.Parse(ficha["tamano"]) * 2; double llega = 0;
    var p = Process.Start(new ProcessStartInfo(exe, "/S" + (destino != null ? " /D=" + carpeta : "")) { UseShellExecute = false, WorkingDirectory = taller });
    // NSIS no dice cuánto falta: se mide lo que ya escribió, primero al abrir la caja y después al copiar.
    while (!p.WaitForExit(250)) {
      double hay = Nuevo(carpeta, desde);
      try { foreach (var t in Directory.GetDirectories(IO.GetTempPath(), "ns*.tmp")) hay += Nuevo(IO.Combine(t, "7z-out"), desde); } catch { }
      llega = Math.Max(llega, Math.Min(.99, hay / total)); avisar(llega);
    }
    if (p.ExitCode != 0) throw new Exception(T("El instalador se cerró con el código ", "The installer stopped with code ") + p.ExitCode + ".");
  }
  static double Nuevo(string carpeta, DateTime desde) {
    double suma = 0; try { foreach (var f in new DirectoryInfo(carpeta).EnumerateFiles("*", SearchOption.AllDirectories)) if (f.CreationTimeUtc >= desde) suma += f.Length; } catch { } return suma;
  }
  // Dónde quedó lo dice el registro de programas instalados.
  string Encontrar() {
    using (var todos = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall")) foreach (var n in todos.GetSubKeyNames()) using (var k = todos.OpenSubKey(n)) {
      if (!Convert.ToString(k.GetValue("DisplayName")).StartsWith(ficha["producto"] + " " + ficha["version"])) continue;
      var ruta = Convert.ToString(k.GetValue("DisplayIcon")).Split(',')[0]; if (File.Exists(ruta)) return ruta;
    }
    return null;
  }

  void Terminar() {
    bajada.Text = T("¡Ya es tuya!", "It's all yours!"); mini.AlTerminar = () => { }; mini.Hacer("festejar", true); panel.Children.Clear();
    Cierre(T("Quedó instalada", "It's installed"), T("La encontrás en el escritorio y en el menú Inicio. Todo lo que elegiste se cambia en Apariencia.", "Find it on your desktop and in the Start menu. You can change everything in Appearance."),
      Grande(T("Abrir ", "Open ") + ficha["producto"], () => { Process.Start(new ProcessStartInfo(programa) { UseShellExecute = false, WorkingDirectory = IO.GetDirectoryName(programa) }); Close(); }), Grande(T("Cerrar", "Close"), Close, false));
  }
  void Fallar(string error) {
    bajada.Text = T("Uy. Algo salió mal", "Oops. Something broke"); mini.Hacer("arbusto", true); panel.Children.Clear();
    Cierre(T("No se pudo instalar", "It couldn't be installed"), error + T(" Tus chats no se tocaron.", " Your chats weren't touched."), Grande(T("Reintentar", "Try again"), () => { bajada.Text = T("Tu Claude, a tu manera", "Your Claude, your way"); Instalar(); }), Grande(T("Cerrar", "Close"), Close, false));
  }
  void Cierre(string que, string detalle, Button principal, Button otro) {
    panel.ColumnDefinitions.Clear(); var caja = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
    var t = new TextBlock { Text = que, FontFamily = bloques, FontSize = 34, HorizontalAlignment = HorizontalAlignment.Center }; AutomationProperties.SetLiveSetting(t, AutomationLiveSetting.Assertive); caja.Children.Add(t);
    caja.Children.Add(new TextBlock { Text = detalle, FontSize = 14.5, Foreground = B("#b5aea3"), TextAlignment = TextAlignment.Center, TextWrapping = TextWrapping.Wrap, MaxWidth = 560, Margin = new Thickness(0, 10, 0, 22) });
    var fila = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center }; otro.Margin = new Thickness(0, 0, 12, 0); fila.Children.Add(otro); fila.Children.Add(principal); caja.Children.Add(fila);
    panel.Children.Add(caja); principal.Loaded += (s, e) => principal.Focus(); Aparecer(panel, 200);
  }

  [STAThread] static void Main(string[] args) {
    foreach (var l in Texto("ficha").Split('\n')) { var i = l.IndexOf('='); if (i > 0) ficha[l.Substring(0, i)] = l.Substring(i + 1); }
    Mini.Cargar(Texto("mini"));
    if (args.Contains("--en")) es = false;
    try { new Application().Run(new Instalador(args)); }
    // Pasa cuando la carpeta está aislada: Windows abre el programa sin permiso ni para usar los temporales.
    catch (UnauthorizedAccessException) { MessageBox.Show(T("Windows no deja que el instalador trabaje desde esta carpeta.\n\nCopialo a Descargas o al Escritorio y abrilo desde ahí.", "Windows won't let the installer work from this folder.\n\nCopy it to Downloads or the Desktop and open it from there."), T("Instalar ", "Install ") + ficha["producto"], MessageBoxButton.OK, MessageBoxImage.Warning); }
    catch (Exception e) { MessageBox.Show(e.Message, T("Instalar ", "Install ") + ficha["producto"], MessageBoxButton.OK, MessageBoxImage.Error); }
  }
}
