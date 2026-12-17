// Minimale protobuf-codering, genoeg voor het Android TV Remote-protocol (v2).
import 'dart:convert';
import 'dart:typed_data';

class PbWriter {
  final BytesBuilder _b = BytesBuilder(copy: false);

  void _varint(int v) {
    while (v >= 0x80) {
      _b.addByte((v & 0x7f) | 0x80);
      v >>= 7;
    }
    _b.addByte(v);
  }

  /// Varint-veld. Nul wordt weggelaten, zoals proto3 dat doet.
  PbWriter int32(int field, int v) {
    if (v == 0) return this;
    _varint(field << 3);
    _varint(v);
    return this;
  }

  PbWriter bytes(int field, List<int> v) {
    _varint((field << 3) | 2);
    _varint(v.length);
    _b.add(v);
    return this;
  }

  PbWriter string(int field, String s) => bytes(field, utf8.encode(s));

  PbWriter message(int field, PbWriter m) => bytes(field, m.toBytes());

  Uint8List toBytes() => _b.toBytes();
}

class PbMessage {
  final Map<int, List<Object>> fields = {};

  PbMessage.parse(Uint8List data) {
    var i = 0;
    int readVarint() {
      var result = 0;
      var shift = 0;
      while (true) {
        final b = data[i++];
        result |= (b & 0x7f) << shift;
        if (b < 0x80) return result;
        shift += 7;
      }
    }

    while (i < data.length) {
      final key = readVarint();
      final field = key >> 3;
      final wire = key & 7;
      Object value;
      switch (wire) {
        case 0:
          value = readVarint();
          break;
        case 1:
          value = Uint8List.sublistView(data, i, i + 8);
          i += 8;
          break;
        case 2:
          final len = readVarint();
          value = Uint8List.sublistView(data, i, i + len);
          i += len;
          break;
        case 5:
          value = Uint8List.sublistView(data, i, i + 4);
          i += 4;
          break;
        default:
          throw FormatException('Onbekend wire type $wire');
      }
      fields.putIfAbsent(field, () => []).add(value);
    }
  }

  bool has(int field) => fields.containsKey(field);

  int intOf(int field) {
    final v = fields[field]?.first;
    return v is int ? v : 0;
  }

  String str(int field) {
    final v = fields[field]?.first;
    return v is Uint8List ? utf8.decode(v, allowMalformed: true) : '';
  }

  PbMessage? msg(int field) {
    final v = fields[field]?.first;
    return v is Uint8List ? PbMessage.parse(v) : null;
  }
}

/// Zet een lengte (varint) voor het bericht.
Uint8List frame(Uint8List body) {
  final b = BytesBuilder(copy: false);
  var v = body.length;
  while (v >= 0x80) {
    b.addByte((v & 0x7f) | 0x80);
    v >>= 7;
  }
  b.addByte(v);
  b.add(body);
  return b.toBytes();
}

/// Knipt een TCP-stroom op in losse berichten.
class FrameReader {
  final List<int> _buf = [];

  List<Uint8List> add(List<int> data) {
    _buf.addAll(data);
    final out = <Uint8List>[];
    while (_buf.isNotEmpty) {
      var len = 0, shift = 0, i = 0;
      var complete = false;
      while (i < _buf.length) {
        final b = _buf[i++];
        len |= (b & 0x7f) << shift;
        shift += 7;
        if (b < 0x80) {
          complete = true;
          break;
        }
      }
      if (!complete || _buf.length < i + len) break;
      out.add(Uint8List.fromList(_buf.sublist(i, i + len)));
      _buf.removeRange(0, i + len);
    }
    return out;
  }
}
