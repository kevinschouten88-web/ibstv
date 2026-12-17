import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'tv_remote.dart';

const _bg = Color(0xFF1B1C1F);
const _body = Color(0xFFE9E7E2);
const _btn = Color(0xFFD9D6CF);
const _btnPress = Color(0xFFC4C0B8);
const _ink = Color(0xFF2B2B2E);
const _accent = Color(0xFF4C8BF5);
const _panel = Color(0xFF26272B);

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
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

class RemoteView extends StatelessWidget {
  final TvRemote tv;
  const RemoteView({super.key, required this.tv});

  Widget _icon(IconData i, [double size = 26]) =>
      Icon(i, color: _ink, size: size);

  @override
  Widget build(BuildContext context) {
    void k(int code) => tv.key(code);
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(14, 8, 14, 28),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 380),
          child: Column(children: [
            _StatusBar(tv: tv),
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.fromLTRB(26, 30, 26, 32),
              decoration: BoxDecoration(
                color: _body,
                borderRadius: const BorderRadius.vertical(
                    top: Radius.circular(150), bottom: Radius.circular(90)),
                boxShadow: const [
                  BoxShadow(color: Colors.black54, blurRadius: 30, offset: Offset(0, 10))
                ],
              ),
              child: Column(children: [
                Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                  PressButton(size: 46, onTap: () => k(TvKey.power), child: _icon(Icons.power_settings_new, 22)),
                  PressButton(size: 46, onTap: () => k(TvKey.input), child: _icon(Icons.input, 22)),
                ]),
                const SizedBox(height: 10),
                _DPad(tv: tv),
                const SizedBox(height: 18),
                Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                  PressButton(onTap: () => k(TvKey.back), child: _icon(Icons.undo)),
                  const SizedBox(width: 30),
                  PressButton(onTap: () => k(TvKey.home), child: _icon(Icons.home_outlined)),
                ]),
                const SizedBox(height: 18),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Column(children: [
                      PressButton(onTap: () => k(TvKey.assist), child: _icon(Icons.mic_none)),
                      const SizedBox(height: 14),
                      PressButton(onTap: () => k(TvKey.settings), child: _icon(Icons.star_border)),
                      const SizedBox(height: 14),
                      PressButton(onTap: () => k(TvKey.mute), child: _icon(Icons.volume_off_outlined)),
                    ]),
                    Container(
                      width: 60,
                      decoration: BoxDecoration(
                          color: _btn, borderRadius: BorderRadius.circular(30)),
                      child: Column(children: [
                        PressButton(
                            size: 60, height: 90, color: Colors.transparent,
                            radius: 30, repeat: true,
                            onTap: () => k(TvKey.volUp),
                            child: _icon(Icons.add)),
                        PressButton(
                            size: 60, height: 90, color: Colors.transparent,
                            radius: 30, repeat: true,
                            onTap: () => k(TvKey.volDown),
                            child: _icon(Icons.remove)),
                      ]),
                    ),
                  ],
                ),
                const SizedBox(height: 22),
                Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                  PressButton(
                    size: 120, height: 44, radius: 22, color: Colors.white,
                    onTap: () => tv.launch('https://www.youtube.com'),
                    child: const Row(mainAxisSize: MainAxisSize.min, children: [
                      Icon(Icons.play_circle_fill, color: Color(0xFFFF0000), size: 20),
                      SizedBox(width: 4),
                      Text('YouTube', style: TextStyle(color: _ink, fontWeight: FontWeight.w700)),
                    ]),
                  ),
                  const SizedBox(width: 14),
                  PressButton(
                    size: 120, height: 44, radius: 22, color: const Color(0xFF111111),
                    pressColor: Colors.black,
                    onTap: () => tv.launch('https://www.netflix.com/title'),
                    child: const Text('NETFLIX',
                        style: TextStyle(
                            color: Color(0xFFE50914),
                            fontWeight: FontWeight.w900,
                            letterSpacing: 1.5)),
                  ),
                ]),
                const SizedBox(height: 20),
                Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                  PressButton(size: 46, repeat: true, onTap: () => k(TvKey.rewind), child: _icon(Icons.fast_rewind, 22)),
                  const SizedBox(width: 18),
                  PressButton(size: 46, onTap: () => k(TvKey.playPause), child: _icon(Icons.play_arrow, 24)),
                  const SizedBox(width: 18),
                  PressButton(size: 46, repeat: true, onTap: () => k(TvKey.forward), child: _icon(Icons.fast_forward, 22)),
                ]),
              ]),
            ),
            const SizedBox(height: 22),
            FilledButton.tonalIcon(
              style: FilledButton.styleFrom(
                  padding: const EdgeInsets.symmetric(horizontal: 26, vertical: 14)),
              onPressed: () => showKeyboardSheet(context, tv),
              icon: const Icon(Icons.keyboard),
              label: const Text('Toetsenbord', style: TextStyle(fontSize: 16)),
            ),
          ]),
        ),
      ),
    );
  }
}

class _StatusBar extends StatelessWidget {
  final TvRemote tv;
  const _StatusBar({required this.tv});

  @override
  Widget build(BuildContext context) {
    final ok = tv.connected;
    final text = ok
        ? 'Verbonden${tv.model.isNotEmpty ? ' met ${tv.model}' : ''}'
        : (tv.message.isNotEmpty ? tv.message : 'Niet verbonden');
    return Row(children: [
      Container(
          width: 10,
          height: 10,
          decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: ok ? const Color(0xFF4CAF50) : const Color(0xFFE55555))),
      const SizedBox(width: 8),
      Expanded(
          child: Text(text,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Colors.white70, fontSize: 13))),
      PopupMenuButton<String>(
        icon: const Icon(Icons.more_vert, color: Colors.white70),
        onSelected: (v) {
          if (v == 'reconnect') tv.connect();
          if (v == 'forget') tv.forget();
        },
        itemBuilder: (_) => const [
          PopupMenuItem(value: 'reconnect', child: Text('Opnieuw verbinden')),
          PopupMenuItem(value: 'forget', child: Text('Andere tv koppelen')),
        ],
      ),
    ]);
  }
}

class _DPad extends StatelessWidget {
  final TvRemote tv;
  const _DPad({required this.tv});

  @override
  Widget build(BuildContext context) {
    Widget dot() => Container(
        width: 7,
        height: 7,
        decoration:
            const BoxDecoration(shape: BoxShape.circle, color: Color(0xFF888888)));
    Widget dir(int code) => PressButton(
        size: 80,
        color: Colors.transparent,
        pressColor: const Color(0x22000000),
        repeat: true,
        shadow: false,
        onTap: () => tv.key(code),
        child: dot());
    return SizedBox(
      width: 236,
      height: 236,
      child: Stack(children: [
        Container(
            decoration: const BoxDecoration(
                color: _btn,
                shape: BoxShape.circle,
                boxShadow: [BoxShadow(color: Color(0x33000000), offset: Offset(0, 3))])),
        Positioned(top: 0, left: 78, child: dir(TvKey.up)),
        Positioned(bottom: 0, left: 78, child: dir(TvKey.down)),
        Positioned(left: 0, top: 78, child: dir(TvKey.left)),
        Positioned(right: 0, top: 78, child: dir(TvKey.right)),
        Positioned(
          left: 58,
          top: 58,
          child: PressButton(
            size: 120,
            color: _body,
            pressColor: const Color(0xFFDEDBD4),
            shadow: false,
            onTap: () => tv.key(TvKey.ok),
            onLongStart: () => tv.key(TvKey.ok, Dir.startLong),
            onLongEnd: () => tv.key(TvKey.ok, Dir.endLong),
            child: const SizedBox(),
          ),
        ),
      ]),
    );
  }
}

/// Knop met indruk-animatie, trilling, herhalen bij vasthouden en lang drukken.
class PressButton extends StatefulWidget {
  final Widget child;
  final double size;
  final double? height;
  final double? radius;
  final Color color;
  final Color pressColor;
  final bool repeat;
  final bool shadow;
  final VoidCallback onTap;
  final VoidCallback? onLongStart;
  final VoidCallback? onLongEnd;

  const PressButton({
    super.key,
    required this.child,
    required this.onTap,
    this.size = 58,
    this.height,
    this.radius,
    this.color = _btn,
    this.pressColor = _btnPress,
    this.repeat = false,
    this.shadow = true,
    this.onLongStart,
    this.onLongEnd,
  });

  @override
  State<PressButton> createState() => _PressButtonState();
}

class _PressButtonState extends State<PressButton> {
  bool _pressed = false, _longSent = false;
  Timer? _t1, _t2;

  void _down(PointerDownEvent _) {
    HapticFeedback.lightImpact();
    setState(() => _pressed = true);
    _longSent = false;
    if (widget.repeat) {
      widget.onTap();
      _t1 = Timer(const Duration(milliseconds: 400), () {
        _t2 = Timer.periodic(
            const Duration(milliseconds: 120), (_) => widget.onTap());
      });
    } else if (widget.onLongStart != null) {
      _t1 = Timer(const Duration(milliseconds: 500), () {
        _longSent = true;
        HapticFeedback.mediumImpact();
        widget.onLongStart!();
      });
    } else {
      widget.onTap();
    }
  }

  void _up(bool released) {
    if (!_pressed) return;
    setState(() => _pressed = false);
    _t1?.cancel();
    _t2?.cancel();
    if (widget.onLongStart != null && !widget.repeat) {
      if (_longSent) {
        widget.onLongEnd?.call();
      } else if (released) {
        widget.onTap();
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
    final h = widget.height ?? widget.size;
    final r = widget.radius ?? h / 2;
    return Listener(
      onPointerDown: _down,
      onPointerUp: (_) => _up(true),
      onPointerCancel: (_) => _up(false),
      child: AnimatedScale(
        scale: _pressed ? 0.94 : 1,
        duration: const Duration(milliseconds: 60),
        child: Container(
          width: widget.size,
          height: h,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: _pressed ? widget.pressColor : widget.color,
            borderRadius: BorderRadius.circular(r),
            boxShadow: widget.shadow && widget.color != Colors.transparent
                ? const [BoxShadow(color: Color(0x33000000), offset: Offset(0, 2))]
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
