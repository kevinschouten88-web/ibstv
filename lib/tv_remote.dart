// Verbinding met een Google TV / Android TV via het "Android TV Remote v2"-protocol.
// Koppelen gebeurt op poort 6467, bedienen op poort 6466 (beide TLS met eigen certificaat).
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:crypto/crypto.dart' as crypto;
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'cert.dart';
import 'proto.dart';

class TvKey {
  static const power = 26, input = 178;
  static const up = 19, down = 20, left = 21, right = 22, ok = 23;
  static const back = 4, home = 3, assist = 219, settings = 176;
  static const volUp = 24, volDown = 25, mute = 164;
  static const playPause = 85, rewind = 89, forward = 90;
  static const del = 67, enter = 66;
}

class Dir {
  static const startLong = 1, endLong = 2, short = 3;
}

enum TvState { setup, connecting, connected, error }

class TvRemote extends ChangeNotifier {
  static const _clientName = 'Telefoon-afstandsbediening';
  // PING | KEY | IME | POWER | VOLUME | APP_LINK
  static const _features = 1 | 2 | 4 | 32 | 64 | 512;

  SharedPreferences? _prefs;
  String? host;
  bool paired = false;
  TvState state = TvState.setup;
  String message = '';
  String model = '';
  String currentApp = '';

  SecureSocket? _sock;
  Timer? _idle, _retry;
  bool _started = false;
  int _active = _features;
  int _imeCounter = 0, _imeField = 0;
  bool _hasImeCounter = false, _hasImeField = false;

  // koppelen
  SecureSocket? _pairSock;
  Completer<void>? _pairStep;
  bool _pairClosed = false;

  bool get connected => state == TvState.connected;

  Future<void> init() async {
    _prefs = await SharedPreferences.getInstance();
    host = _prefs!.getString('host');
    paired = _prefs!.getBool('paired') ?? false;
    if (host != null && paired) {
      await connect();
    } else {
      _set(TvState.setup, '');
    }
  }

  void _set(TvState s, String msg) {
    state = s;
    message = msg;
    notifyListeners();
  }

  // ---------- certificaat ----------

  Future<SecurityContext> _context() async {
    final prefs = _prefs ??= await SharedPreferences.getInstance();
    var cert = prefs.getString('cert');
    var key = prefs.getString('key');
    if (cert == null || key == null) {
      final c = await compute(generateClientCert, '');
      cert = c['cert']!;
      key = c['key']!;
      await prefs.setString('cert', cert);
      await prefs.setString('key', key);
    }
    final ctx = SecurityContext(withTrustedRoots: false);
    ctx.useCertificateChainBytes(utf8.encode(cert));
    ctx.usePrivateKeyBytes(utf8.encode(key));
    return ctx;
  }

  // ---------- koppelen ----------

  Future<void> startPairing(String ip) async {
    cancelPairing();
    disconnect();
    host = ip.trim();
    _pairClosed = false;
    final ctx = await _context();
    final sock = await SecureSocket.connect(host!, 6467,
        context: ctx,
        onBadCertificate: (_) => true,
        timeout: const Duration(seconds: 6));
    _pairSock = sock;
    final reader = FrameReader();
    _pairStep = Completer<void>();
    sock.listen(
      (data) {
        for (final m in reader.add(data)) {
          _onPairMessage(m);
        }
      },
      onError: (Object e) => _pairFailed('Verbinding mislukt: $e'),
      onDone: () => _pairFailed('De tv heeft de verbinding gesloten'),
      cancelOnError: true,
    );
    _sendPair(PbWriter().message(
        10, PbWriter().string(1, 'atvremote').string(2, _clientName)));
    await _pairStep!.future.timeout(const Duration(seconds: 10));
  }

  void _sendPair(PbWriter inner) {
    // OuterMessage: protocol_version=2, status=OK(200) + inhoud
    final outer = PbWriter().int32(1, 2).int32(2, 200);
    final body = BytesBuilder()
      ..add(outer.toBytes())
      ..add(inner.toBytes());
    _pairSock?.add(frame(body.toBytes()));
  }

  PbWriter _encoding() => PbWriter().int32(1, 3).int32(2, 6); // HEX, 6 tekens

  void _onPairMessage(Uint8List raw) {
    final m = PbMessage.parse(raw);
    final status = m.intOf(2);
    if (status != 200) {
      _pairFailed(status == 402
          ? 'Verkeerde code'
          : 'De tv weigerde het koppelen (status $status)');
      return;
    }
    if (m.has(11)) {
      // pairing_request_ack -> options
      _sendPair(PbWriter().message(
          20, PbWriter().message(1, _encoding()).int32(3, 1)));
    } else if (m.has(20)) {
      // options -> configuration
      _sendPair(PbWriter()
          .message(30, PbWriter().message(1, _encoding()).int32(2, 1)));
    } else if (m.has(31) || m.has(41)) {
      // configuration_ack (code staat op tv) of secret_ack (gekoppeld)
      final c = _pairStep;
      if (c != null && !c.isCompleted) c.complete();
    }
  }

  void _pairFailed(String why) {
    _pairClosed = true;
    final c = _pairStep;
    if (c != null && !c.isCompleted) c.completeError(Exception(why));
  }

  Future<void> finishPairing(String code) async {
    code = code.trim().toUpperCase();
    if (!RegExp(r'^[0-9A-F]{6}$').hasMatch(code)) {
      throw Exception('De code bestaat uit 6 tekens (0-9 en A-F)');
    }
    final sock = _pairSock;
    if (sock == null || _pairClosed) {
      throw Exception('Koppelen is verlopen. Begin opnieuw.');
    }
    final client = rsaFromCertificate(pemToDer(_prefs!.getString('cert')!));
    final serverCert = sock.peerCertificate;
    if (serverCert == null) throw Exception('Geen certificaat van de tv');
    final server = rsaFromCertificate(serverCert.der);

    final input = BytesBuilder()
      ..add(client[0])
      ..add(client[1])
      ..add(server[0])
      ..add(server[1]);
    for (var i = 2; i < 6; i += 2) {
      input.addByte(int.parse(code.substring(i, i + 2), radix: 16));
    }
    final hash = crypto.sha256.convert(input.toBytes()).bytes;
    if (hash[0] != int.parse(code.substring(0, 2), radix: 16)) {
      throw Exception('Verkeerde code, kijk nog eens goed op de tv');
    }
    _pairStep = Completer<void>();
    _sendPair(PbWriter().message(40, PbWriter().bytes(1, hash)));
    await _pairStep!.future.timeout(const Duration(seconds: 10));

    _pairStep = null;
    sock.destroy();
    _pairSock = null;
    paired = true;
    await _prefs!.setString('host', host!);
    await _prefs!.setBool('paired', true);
    await connect();
  }

  void cancelPairing() {
    _pairStep = null;
    _pairSock?.destroy();
    _pairSock = null;
  }

  Future<void> forget() async {
    disconnect();
    cancelPairing();
    paired = false;
    await _prefs?.setBool('paired', false);
    _set(TvState.setup, '');
  }

  // ---------- bedienen ----------

  Future<void> connect() async {
    if (host == null || !paired) return;
    disconnect();
    _set(TvState.connecting, 'Verbinden met $host…');
    try {
      final ctx = await _context();
      final sock = await SecureSocket.connect(host!, 6466,
          context: ctx,
          onBadCertificate: (_) => true,
          timeout: const Duration(seconds: 6));
      _sock = sock;
      _started = false;
      final reader = FrameReader();
      sock.listen(
        (data) {
          for (final m in reader.add(data)) {
            _onMessage(m);
          }
        },
        onError: (Object e) => _closed(sock, e),
        onDone: () => _closed(sock, null),
        cancelOnError: true,
      );
      _resetIdle();
    } on HandshakeException {
      _authFailed();
    } on TlsException {
      _authFailed();
    } catch (e) {
      _set(TvState.error,
          'Geen verbinding met $host. Staat de Streamer aan en zit je op dezelfde wifi?');
      _scheduleRetry();
    }
  }

  void _authFailed() {
    paired = false;
    _prefs?.setBool('paired', false);
    _set(TvState.setup, 'De tv herkent deze telefoon niet meer. Koppel opnieuw.');
  }

  void _closed(SecureSocket s, Object? err) {
    if (!identical(s, _sock)) return;
    _sock = null;
    _idle?.cancel();
    if (!_started && err is TlsException) {
      _authFailed();
      return;
    }
    _set(TvState.error, 'Verbinding verbroken, opnieuw verbinden…');
    _scheduleRetry();
  }

  void _scheduleRetry() {
    _retry?.cancel();
    _retry = Timer(const Duration(seconds: 3), () {
      if (state != TvState.connected && paired) connect();
    });
  }

  void disconnect() {
    _retry?.cancel();
    _idle?.cancel();
    final s = _sock;
    _sock = null;
    s?.destroy();
  }

  /// Bij terugkeren naar de app.
  void ensureConnected() {
    if (paired && state != TvState.connected && state != TvState.connecting) {
      connect();
    }
  }

  void _resetIdle() {
    _idle?.cancel();
    // De tv pingt elke 5 s; na 16 s stilte is de verbinding dood.
    _idle = Timer(const Duration(seconds: 16), () {
      final s = _sock;
      if (s != null) _closed(s, null);
      s?.destroy();
    });
  }

  void _send(PbWriter m) {
    final s = _sock;
    if (s == null) return;
    try {
      s.add(frame(m.toBytes()));
    } catch (_) {
      _closed(s, null);
    }
  }

  void _onMessage(Uint8List raw) {
    _resetIdle();
    final PbMessage m;
    try {
      m = PbMessage.parse(raw);
    } catch (_) {
      return;
    }
    if (m.has(1)) {
      // remote_configure
      final cfg = m.msg(1)!;
      final info = cfg.msg(2);
      model = info?.str(1) ?? '';
      _active = _features & cfg.intOf(1);
      _send(PbWriter().message(
          1,
          PbWriter().int32(1, _active).message(
              2,
              PbWriter()
                  .int32(3, 1)
                  .string(4, '1')
                  .string(5, 'atvremote')
                  .string(6, '1.0.0'))));
    } else if (m.has(2)) {
      _send(PbWriter().message(2, PbWriter().int32(1, _active)));
    } else if (m.has(8)) {
      _send(PbWriter().message(9, PbWriter().int32(1, m.msg(8)!.intOf(1))));
    } else if (m.has(20)) {
      final inj = m.msg(20)!;
      final app = inj.msg(1);
      currentApp = app?.str(12) ?? '';
      _imeCounter = app?.intOf(1) ?? 0;
      _imeField = inj.msg(2)?.intOf(1) ?? 0;
      _hasImeCounter = _imeCounter != 0;
      _hasImeField = _imeField != 0;
      notifyListeners();
    } else if (m.has(22)) {
      final st = m.msg(22)!.msg(2);
      if (st != null) {
        _imeField = st.intOf(1);
        _hasImeField = true;
      }
    } else if (m.has(21)) {
      final b = m.msg(21)!;
      if (!_hasImeCounter) _imeCounter = b.intOf(1);
      if (!_hasImeField) _imeField = b.intOf(2);
    } else if (m.has(40)) {
      _started = true;
      _retry?.cancel();
      _set(TvState.connected, '');
    }
  }

  // ---------- opdrachten ----------

  void key(int code, [int direction = Dir.short]) {
    _send(PbWriter()
        .message(10, PbWriter().int32(1, code).int32(2, direction)));
  }

  void text(String t) {
    if (t.isEmpty) return;
    final n = t.runes.length;
    final obj = PbWriter().int32(1, n).int32(2, n).string(3, t);
    final edit = PbWriter().int32(1, 1).message(2, obj);
    final batch = PbWriter()
        .int32(1, _imeCounter)
        .int32(2, _imeField)
        .message(3, edit);
    _send(PbWriter().message(21, batch));
  }

  void launch(String link) {
    _send(PbWriter().message(90, PbWriter().string(1, link)));
  }

  // ---------- zoeken in het netwerk ----------

  static Future<List<String>> scan() async {
    final ifaces = List.of(await NetworkInterface.list(
        type: InternetAddressType.IPv4, includeLoopback: false));
    bool private(String ip) {
      final p = ip.split('.').map(int.parse).toList();
      return p[0] == 10 ||
          (p[0] == 192 && p[1] == 168) ||
          (p[0] == 172 && p[1] >= 16 && p[1] <= 31);
    }

    // wifi-adapters eerst (wlan op Android, en0 op iPhone)
    ifaces.sort((a, b) {
      int rank(NetworkInterface i) =>
          (i.name.startsWith('wlan') || i.name.startsWith('en')) ? 0 : 1;
      return rank(a) - rank(b);
    });
    final own = <String>{};
    final prefixes = <String>[];
    for (final i in ifaces) {
      for (final a in i.addresses) {
        if (!private(a.address)) continue;
        own.add(a.address);
        final pre = a.address.substring(0, a.address.lastIndexOf('.'));
        if (!prefixes.contains(pre)) prefixes.add(pre);
      }
    }
    final found = <String>[];
    for (final pre in prefixes.take(2)) {
      final ips = [
        for (var h = 1; h < 255; h++) '$pre.$h'
      ].where((ip) => !own.contains(ip)).toList();
      for (var i = 0; i < ips.length; i += 64) {
        final batch = ips.skip(i).take(64);
        await Future.wait(batch.map((ip) async {
          try {
            final s = await Socket.connect(ip, 6466,
                timeout: const Duration(milliseconds: 800));
            s.destroy();
            found.add(ip);
          } catch (_) {}
        }));
      }
      if (found.isNotEmpty) break;
    }
    found.sort();
    return found;
  }
}
