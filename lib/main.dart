import 'dart:async';
import 'dart:io' show Platform;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'tv_remote.dart';

const _bg = Color(0xFF1B1C1F);
const _accent = Color(0xFF4C8BF5);
const _panel = Color(0xFF26272B);

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  // Volledig scherm, zodat de afstandsbediening op ware grootte past.
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  runApp(const RemoteApp());
}

class RemoteApp extends StatelessWidget {
  const RemoteApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'TV Remote',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        brightness: Brightness.dark,
        scaffoldBackgroundColor: _bg,
        colorScheme: ColorScheme.fromSeed(
            seedColor: _accent, brightness: Brightness.dark),
      ),
      home: const HomePage(),
    );
  }
}

class HomePage extends StatefulWidget {
  const HomePage({super.key});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> with WidgetsBindingObserver {
  final tv = TvRemote();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    tv.init();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    tv.disconnect();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    if (s == AppLifecycleState.resumed) tv.ensureConnected();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: ListenableBuilder(
          listenable: tv,
          builder: (context, _) => tv.paired
              ? RemoteView(tv: tv)
              : PairingView(tv: tv),
        ),
      ),
    );
  }
}

// ============================================================ koppelen

class PairingView extends StatefulWidget {
  final TvRemote tv;
  const PairingView({super.key, required this.tv});

  @override
  State<PairingView> createState() => _PairingViewState();
}

class _PairingViewState extends State<PairingView> {
  final _ip = TextEditingController();
  final _code = TextEditingController();
  List<String> _found = [];
  bool _scanning = false, _busy = false, _codeStep = false;
  String _info = '';

  @override
  void initState() {
    super.initState();
    _ip.text = widget.tv.host ?? '';
    _scan();
  }

  Future<void> _scan() async {
    setState(() {
      _scanning = true;
      _info = '';
    });
    try {
      final f = await TvRemote.scan();
      if (!mounted) return;
      setState(() {
        _found = f;
        if (f.length == 1 && _ip.text.isEmpty) _ip.text = f.first;
        if (f.isEmpty) {
          _info =
              'Niets gevonden. Vul het IP-adres zelf in (op de tv: Instellingen → Systeem → Over → Status).';
        }
      });
    } catch (_) {
    } finally {
      if (mounted) setState(() => _scanning = false);
    }
  }

  Future<void> _start() async {
    final ip = _ip.text.trim();
    if (ip.isEmpty) {
      setState(() => _info = 'Vul een IP-adres in');
      return;
    }
    setState(() {
      _busy = true;
      _info = 'Bezig… de eerste keer kan dit een halve minuut duren.';
    });
    try {
      await widget.tv.startPairing(ip);
      setState(() {
        _codeStep = true;
        _info = '';
      });
    } catch (e) {
      setState(() => _info = 'Kan $ip niet bereiken. ${_clean(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _finish() async {
    setState(() {
      _busy = true;
      _info = '';
    });
    try {
      await widget.tv.finishPairing(_code.text);
    } catch (e) {
      if (mounted) setState(() => _info = _clean(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _clean(Object e) => e is TimeoutException
      ? 'De tv reageerde niet op tijd. Probeer het opnieuw.'
      : e.toString().replaceFirst('Exception: ', '');

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Icon(Icons.tv, size: 56, color: _accent),
              const SizedBox(height: 12),
              Text('Koppel je Google TV Streamer',
                  textAlign: TextAlign.center, style: t.titleLarge),
              const SizedBox(height: 8),
              if (widget.tv.message.isNotEmpty)
                Text(widget.tv.message,
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Colors.orangeAccent)),
              const SizedBox(height: 20),
              if (!_codeStep) ...[
                const Text(
                    'Zet de tv aan en zorg dat je telefoon op dezelfde wifi zit.',
                    style: TextStyle(color: Colors.white70)),
                const SizedBox(height: 16),
                if (_scanning)
                  const Row(children: [
                    SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2)),
                    SizedBox(width: 12),
                    Text('Zoeken in je netwerk…'),
                  ]),
                for (final ip in _found)
                  Card(
                    color: _panel,
                    child: ListTile(
                      leading: const Icon(Icons.tv),
                      title: Text('Gevonden: $ip'),
                      trailing: _ip.text == ip
                          ? const Icon(Icons.check, color: _accent)
                          : null,
                      onTap: () => setState(() => _ip.text = ip),
                    ),
                  ),
                const SizedBox(height: 12),
                TextField(
                  controller: _ip,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(
                      labelText: 'IP-adres van de Streamer',
                      hintText: 'bijv. 192.168.1.45',
                      border: OutlineInputBorder()),
                ),
                const SizedBox(height: 12),
                Row(children: [
                  Expanded(
                      child: OutlinedButton(
                          onPressed: _scanning || _busy ? null : _scan,
                          child: const Text('Opnieuw zoeken'))),
                  const SizedBox(width: 12),
                  Expanded(
                      child: FilledButton(
                          onPressed: _busy ? null : _start,
                          child: const Text('Koppelen'))),
                ]),
              ] else ...[
                const Text('Er staat nu een code op je tv. Vul die hier in:',
                    style: TextStyle(color: Colors.white70)),
                const SizedBox(height: 16),
                TextField(
                  controller: _code,
                  autofocus: true,
                  maxLength: 6,
                  textAlign: TextAlign.center,
                  textCapitalization: TextCapitalization.characters,
                  autocorrect: false,
                  enableSuggestions: false,
                  style: const TextStyle(fontSize: 28, letterSpacing: 8),
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp('[0-9a-fA-F]')),
                    TextInputFormatter.withFunction((o, n) =>
                        n.copyWith(text: n.text.toUpperCase())),
                  ],
                  decoration: const InputDecoration(
                      border: OutlineInputBorder(), counterText: ''),
                  onSubmitted: (_) => _finish(),
                ),
                const SizedBox(height: 12),
                Row(children: [
                  Expanded(
                      child: OutlinedButton(
                          onPressed: _busy
                              ? null
                              : () {
                                  widget.tv.cancelPairing();
                                  setState(() => _codeStep = false);
                                },
                          child: const Text('Terug'))),
                  const SizedBox(width: 12),
                  Expanded(
                      child: FilledButton(
                          onPressed: _busy ? null : _finish,
                          child: const Text('Bevestigen'))),
                ]),
              ],
              const SizedBox(height: 16),
              if (_busy) const LinearProgressIndicator(),
              if (_info.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: Text(_info,
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.white70)),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

// ============================================================ afstandsbediening

/// Maten van de originele Google TV Streamer-afstandsbediening (mm).
const _remoteW = 38.0;
const _remoteH = 137.0;
const _porcelain = Color(0xFFE9E5DC);
const _porcelainDark = Color(0xFFD6D1C6);
const _rim = Color(0xFFC9C3B7);

class RemoteView extends StatefulWidget {
  final TvRemote tv;
  const RemoteView({super.key, required this.tv});

  @override
  State<RemoteView> createState() => _RemoteViewState();
}

class _RemoteViewState extends State<RemoteView> {
  double _factor = 1.0; // eigen correctie voor de schermgrootte

  @override
  void initState() {
    super.initState();
    SharedPreferences.getInstance().then((p) {
      if (mounted) setState(() => _factor = p.getDouble('sizeFactor') ?? 1.0);
    });
  }

  Future<void> _adjustSize() async {
    var f = _factor;
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, set) => AlertDialog(
          title: const Text('Grootte aanpassen'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            const Text(
                'Leg de echte afstandsbediening naast je telefoon en schuif tot ze even groot zijn.'),
            Slider(
              value: f,
              min: 0.7,
              max: 1.3,
              divisions: 60,
              label: '${(f * 100).round()}%',
              onChanged: (v) {
                set(() => f = v);
                setState(() => _factor = v);
              },
            ),
          ]),
          actions: [
            TextButton(
                onPressed: () {
                  set(() => f = 1.0);
                  setState(() => _factor = 1.0);
                },
                child: const Text('Standaard')),
            FilledButton(
                onPressed: () => Navigator.pop(ctx), child: const Text('Klaar')),
          ],
        ),
      ),
    );
    final p = await SharedPreferences.getInstance();
    await p.setDouble('sizeFactor', _factor);
  }

  @override
  Widget build(BuildContext context) {
    final tv = widget.tv;
    return LayoutBuilder(builder: (context, c) {
      // Echte grootte: ~160 logische pixels per inch (Android), ~156 op iPhone.
      final perInch = Platform.isIOS ? 156.0 : 160.0;
      final real = perInch / 25.4 * _factor; // pixels per mm
      final fit = [
        (c.maxHeight - 8) / _remoteH,
        (c.maxWidth - 8) / _remoteW,
      ].reduce((a, b) => a < b ? a : b);
      final s = real < fit ? real : fit;
      return Stack(children: [
        Center(child: RemoteBody(tv: tv, mm: s)),
        Positioned(top: 8, left: 10, width: ((c.maxWidth - _remoteW * s) / 2 - 14).clamp(0.0, 400.0), child: _Status(tv: tv)),
        Positioned(
          top: 0,
          right: 0,
          child: PopupMenuButton<String>(
            icon: const Icon(Icons.more_vert, color: Colors.white70),
            onSelected: (v) {
              if (v == 'reconnect') tv.connect();
              if (v == 'size') _adjustSize();
              if (v == 'forget') tv.forget();
            },
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'reconnect', child: Text('Opnieuw verbinden')),
              PopupMenuItem(value: 'size', child: Text('Grootte aanpassen')),
              PopupMenuItem(value: 'forget', child: Text('Andere tv koppelen')),
            ],
          ),
        ),
        Positioned(
          right: 12,
          bottom: 16,
          child: FloatingActionButton(
            heroTag: 'kbd',
            backgroundColor: const Color(0xFF2C2D31),
            foregroundColor: Colors.white,
            tooltip: 'Toetsenbord',
            onPressed: () => showKeyboardSheet(context, tv),
            child: const Icon(Icons.keyboard),
          ),
        ),
      ]);
    });
  }
}

class _Status extends StatelessWidget {
  final TvRemote tv;
  const _Status({required this.tv});

  @override
  Widget build(BuildContext context) {
    final ok = tv.connected;
    final text = ok
        ? (tv.model.isNotEmpty ? tv.model : 'Verbonden')
        : (tv.state == TvState.connecting ? 'Verbinden…' : 'Niet verbonden');
    return GestureDetector(
      onTap: () {
        if (!ok && tv.message.isNotEmpty) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(tv.message)));
        }
      },
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
            width: 10,
            height: 10,
            decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: ok ? const Color(0xFF4CAF50) : const Color(0xFFE55555))),
        const SizedBox(height: 6),
        Text(text,
            maxLines: 3,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(color: Colors.white60, fontSize: 11)),
      ]),
    );
  }
}

/// De afstandsbediening op ware grootte. [mm] = pixels per millimeter.
class RemoteBody extends StatelessWidget {
  final TvRemote tv;
  final double mm;
  const RemoteBody({super.key, required this.tv, required this.mm});

  @override
  Widget build(BuildContext context) {
    // Plaats een knop met het midden op (cx, cy) in mm; cx vanaf het midden.
    Widget at(double cx, double cy, double w, double h, Widget child) =>
        Positioned(
            left: (_remoteW / 2 + cx - w / 2) * mm,
            top: (cy - h / 2) * mm,
            width: w * mm,
            height: h * mm,
            child: child);
    Widget icon(IconData i, [double size = 4.6]) =>
        Icon(i, color: const Color(0xFF55524C), size: size * mm);
    Widget round(double d, int key, Widget child, {bool repeat = false}) =>
        PressButton(
            size: d * mm,
            color: _porcelain,
            pressColor: _porcelainDark,
            rim: true,
            repeat: repeat,
            onTap: () => tv.key(key),
            child: child);

    return Container(
      width: _remoteW * mm,
      height: _remoteH * mm,
      decoration: BoxDecoration(
        color: _porcelain,
        borderRadius: BorderRadius.circular(_remoteW / 2 * mm),
        boxShadow: const [
          BoxShadow(color: Colors.black54, blurRadius: 24, offset: Offset(0, 8)),
        ],
      ),
      child: Stack(clipBehavior: Clip.none, children: [
        // stuurvlak met OK
        at(0, 18.5, 30, 30, DPad(tv: tv, size: 30 * mm)),
        // terug / home
        at(-8.5, 40.7, 11, 11, round(11, TvKey.back, icon(Icons.arrow_back))),
        at(8.5, 40.7, 11, 11, round(11, TvKey.home, icon(Icons.home))),
        // assistent / dempen
        at(-8.5, 55.6, 11, 11, round(11, TvKey.assist, icon(Icons.mic_none))),
        at(-8.5, 71.7, 11, 11, round(11, TvKey.mute, icon(Icons.volume_off))),
        // volumewip
        at(8.4, 63.8, 11, 27, _VolumeRocker(tv: tv, mm: mm)),
        // waar YouTube en Netflix zaten: afspelen/pauze en bron
        at(-8.5, 87.7, 11, 11, round(11, TvKey.playPause, icon(Icons.play_arrow))),
        at(8.5, 87.7, 11, 11, round(11, TvKey.input, icon(Icons.input, 4.2))),
        // onderste rij: aan/uit, lampje, ster
        at(-8.5, 103, 7, 7, round(7, TvKey.power, icon(Icons.power_settings_new, 3.4))),
        at(0, 103, 2.6, 1.1, Container(
            decoration: BoxDecoration(
                color: const Color(0xFF3A3835),
                borderRadius: BorderRadius.circular(1 * mm)))),
        at(8.5, 103, 7, 7, round(7, TvKey.settings, icon(Icons.star, 3.4))),
      ]),
    );
  }
}

class _VolumeRocker extends StatelessWidget {
  final TvRemote tv;
  final double mm;
  const _VolumeRocker({required this.tv, required this.mm});

  @override
  Widget build(BuildContext context) {
    Widget half(int key, IconData i, BorderRadius r) => PressButton(
        size: 11 * mm,
        height: 13.5 * mm,
        borderRadius: r,
        color: Colors.transparent,
        pressColor: const Color(0x18000000),
        shadow: false,
        repeat: true,
        onTap: () => tv.key(key),
        child: Icon(i, color: const Color(0xFF55524C), size: 4.6 * mm));
    final r = Radius.circular(5.5 * mm);
    return Container(
      decoration: BoxDecoration(
        color: _porcelain,
        borderRadius: BorderRadius.circular(5.5 * mm),
        border: Border.all(color: _rim, width: 0.35 * mm),
        boxShadow: const [BoxShadow(color: Color(0x30000000), blurRadius: 3, offset: Offset(0, 2))],
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(5.5 * mm),
        child: Column(children: [
          half(TvKey.volUp, Icons.add, BorderRadius.vertical(top: r)),
          half(TvKey.volDown, Icons.remove, BorderRadius.vertical(bottom: r)),
        ]),
      ),
    );
  }
}

/// Rond stuurvlak: drukken op de rand = richting (vasthouden herhaalt), midden = OK.
class DPad extends StatefulWidget {
  final TvRemote tv;
  final double size;
  const DPad({super.key, required this.tv, required this.size});

  @override
  State<DPad> createState() => _DPadState();
}

class _DPadState extends State<DPad> {
  static const _dirs = [TvKey.up, TvKey.right, TvKey.down, TvKey.left];
  int? _zone; // 0 omhoog, 1 rechts, 2 omlaag, 3 links, 4 OK
  bool _longSent = false;
  Timer? _t1, _t2;

  double get _okR => widget.size * 11 / 30 / 2;

  int? _zoneAt(Offset p) {
    final c = widget.size / 2;
    final d = p - Offset(c, c);
    if (d.distance > c) return null;
    if (d.distance < _okR) return 4;
    if (d.dx.abs() > d.dy.abs()) return d.dx > 0 ? 1 : 3;
    return d.dy < 0 ? 0 : 2;
  }

  void _down(PointerDownEvent e) {
    final z = _zoneAt(e.localPosition);
    if (z == null) return;
    HapticFeedback.lightImpact();
    setState(() => _zone = z);
    _longSent = false;
    if (z == 4) {
      _t1 = Timer(const Duration(milliseconds: 500), () {
        _longSent = true;
        HapticFeedback.mediumImpact();
        widget.tv.key(TvKey.ok, Dir.startLong);
      });
    } else {
      final key = _dirs[z];
      widget.tv.key(key);
      _t1 = Timer(const Duration(milliseconds: 400), () {
        _t2 = Timer.periodic(
            const Duration(milliseconds: 120), (_) => widget.tv.key(key));
      });
    }
  }

  void _up(bool released) {
    final z = _zone;
    if (z == null) return;
    setState(() => _zone = null);
    _t1?.cancel();
    _t2?.cancel();
    if (z == 4) {
      if (_longSent) {
        widget.tv.key(TvKey.ok, Dir.endLong);
      } else if (released) {
        widget.tv.key(TvKey.ok);
      }
    }
  }

  @override
  void dispose() {
    _t1?.cancel();
    _t2?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Listener(
      onPointerDown: _down,
      onPointerUp: (_) => _up(true),
      onPointerCancel: (_) => _up(false),
      child: CustomPaint(
        size: Size.square(widget.size),
        painter: _DPadPainter(_zone, _okR),
      ),
    );
  }
}

class _DPadPainter extends CustomPainter {
  final int? zone;
  final double okR;
  _DPadPainter(this.zone, this.okR);

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final r = size.width / 2;
    final rim = size.width / 30 * 0.4;
    canvas.drawCircle(c + Offset(0, rim * 2), r,
        Paint()
          ..color = const Color(0x30000000)
          ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 3));
    canvas.drawCircle(c, r, Paint()..color = _porcelain);
    canvas.drawCircle(c, r - rim / 2,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = rim
          ..color = _rim);
    if (zone != null && zone! < 4) {
      // ingedrukte richting donkerder
      const quarter = 3.141592653589793 / 2;
      final start = -quarter - quarter / 2 + zone! * quarter;
      final path = Path()
        ..addArc(Rect.fromCircle(center: c, radius: r - rim), start, quarter)
        ..arcTo(Rect.fromCircle(center: c, radius: okR), start + quarter, -quarter, false)
        ..close();
      canvas.drawPath(path, Paint()..color = const Color(0x16000000));
    }
    // OK-knop
    canvas.drawCircle(c, okR,
        Paint()..color = zone == 4 ? _porcelainDark : _porcelain);
    canvas.drawCircle(c, okR - rim / 2,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = rim
          ..color = _rim);
  }

  @override
  bool shouldRepaint(_DPadPainter old) => old.zone != zone || old.okR != okR;
}

/// Knop met indruk-animatie, trilling, herhalen bij vasthouden en lang drukken.
class PressButton extends StatefulWidget {
  final Widget child;
  final double size;
  final double? height;
  final BorderRadius? borderRadius;
  final Color color;
  final Color pressColor;
  final bool repeat;
  final bool shadow;
  final bool rim;
  final VoidCallback onTap;

  const PressButton({
    super.key,
    required this.child,
    required this.onTap,
    this.size = 58,
    this.height,
    this.borderRadius,
    this.color = _porcelain,
    this.pressColor = _porcelainDark,
    this.repeat = false,
    this.shadow = true,
    this.rim = false,
  });

  @override
  State<PressButton> createState() => _PressButtonState();
}

class _PressButtonState extends State<PressButton> {
  bool _pressed = false;
  Timer? _t1, _t2;

  void _down(PointerDownEvent _) {
    HapticFeedback.lightImpact();
    setState(() => _pressed = true);
    widget.onTap();
    if (widget.repeat) {
      _t1 = Timer(const Duration(milliseconds: 400), () {
        _t2 = Timer.periodic(
            const Duration(milliseconds: 120), (_) => widget.onTap());
      });
    }
  }

  void _up() {
    if (!_pressed) return;
    setState(() => _pressed = false);
    _t1?.cancel();
    _t2?.cancel();
  }

  @override
  void dispose() {
    _t1?.cancel();
    _t2?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final h = widget.height ?? widget.size;
    final radius = widget.borderRadius ?? BorderRadius.circular(h / 2);
    return Listener(
      onPointerDown: _down,
      onPointerUp: (_) => _up(),
      onPointerCancel: (_) => _up(),
      child: AnimatedScale(
        scale: _pressed ? 0.95 : 1,
        duration: const Duration(milliseconds: 60),
        child: Container(
          width: widget.size,
          height: h,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: _pressed ? widget.pressColor : widget.color,
            borderRadius: radius,
            border: widget.rim
                ? Border.all(color: _rim, width: widget.size * 0.035)
                : null,
            boxShadow: widget.shadow && widget.color != Colors.transparent
                ? const [BoxShadow(color: Color(0x30000000), blurRadius: 3, offset: Offset(0, 2))]
                : null,
          ),
          child: widget.child,
        ),
      ),
    );
  }
}

// ============================================================ toetsenbord

void showKeyboardSheet(BuildContext context, TvRemote tv) {
  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    backgroundColor: _panel,
    shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    builder: (ctx) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(ctx).viewInsets.bottom),
      child: KeyboardPanel(tv: tv),
    ),
  );
}

class KeyboardPanel extends StatefulWidget {
  final TvRemote tv;
  const KeyboardPanel({super.key, required this.tv});

  @override
  State<KeyboardPanel> createState() => _KeyboardPanelState();
}

class _KeyboardPanelState extends State<KeyboardPanel> {
  final _c = TextEditingController();
  String _prev = '';

  void _changed(String now) {
    final a = _prev.runes.toList();
    final b = now.runes.toList();
    var i = 0;
    while (i < a.length && i < b.length && a[i] == b[i]) {
      i++;
    }
    for (var d = 0; d < a.length - i; d++) {
      widget.tv.key(TvKey.del);
    }
    if (i < b.length) widget.tv.text(String.fromCharCodes(b.sublist(i)));
    _prev = now;
  }

  void _reset() {
    _c.clear();
    _prev = '';
  }

  Future<void> _paste() async {
    final data = await Clipboard.getData(Clipboard.kTextPlain);
    final t = data?.text ?? '';
    if (t.isNotEmpty) {
      widget.tv.text(t);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Tekst geplakt op de tv')));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    Widget b(String label, IconData icon, VoidCallback f, {bool primary = false}) =>
        Expanded(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: primary
                ? FilledButton.icon(onPressed: f, icon: Icon(icon, size: 18), label: Text(label))
                : FilledButton.tonalIcon(onPressed: f, icon: Icon(icon, size: 18), label: Text(label)),
          ),
        );
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 18, 16, 20),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Text('Typen op de tv',
            style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
        const SizedBox(height: 4),
        const Text('Kies eerst een zoek- of tekstveld op de tv.',
            style: TextStyle(color: Colors.white60, fontSize: 13)),
        const SizedBox(height: 14),
        TextField(
          controller: _c,
          autofocus: true,
          autocorrect: false,
          enableSuggestions: false,
          textInputAction: TextInputAction.search,
          style: const TextStyle(fontSize: 18),
          decoration: const InputDecoration(
              hintText: 'Typ hier…', border: OutlineInputBorder()),
          onChanged: _changed,
          onEditingComplete: () {}, // toetsenbord open houden
          onSubmitted: (_) {
            widget.tv.key(TvKey.enter);
            _reset();
          },
        ),
        const SizedBox(height: 12),
        Row(children: [
          b('Wissen', Icons.backspace_outlined, () {
            widget.tv.key(TvKey.del);
            if (_c.text.isNotEmpty) {
              final r = _c.text.runes.toList()..removeLast();
              _c.text = String.fromCharCodes(r);
              _prev = _c.text;
            }
          }),
          b('Plakken', Icons.content_paste, _paste),
          b('Enter', Icons.keyboard_return, () {
            widget.tv.key(TvKey.enter);
            _reset();
          }, primary: true),
        ]),
      ]),
    );
  }
}
