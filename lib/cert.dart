// Eigen certificaat (eenmalig gemaakt) en uitlezen van RSA-sleutels uit certificaten.
import 'dart:convert';
import 'dart:typed_data';

import 'package:basic_utils/basic_utils.dart';

/// Maakt een RSA-sleutel en zelfondertekend certificaat. Draait in een apart isolate.
Map<String, String> generateClientCert(String _) {
  final pair = CryptoUtils.generateRSAKeyPair(keySize: 2048);
  final priv = pair.privateKey as RSAPrivateKey;
  final pub = pair.publicKey as RSAPublicKey;
  final csr = X509Utils.generateRsaCsrPem({'CN': 'atvremote'}, priv, pub);
  final cert = X509Utils.generateSelfSignedCertificate(priv, csr, 3650,
      serialNumber: '1000');
  final key = CryptoUtils.encodeRSAPrivateKeyToPemPkcs1(priv);
  return {'cert': cert, 'key': key};
}

Uint8List pemToDer(String pem) {
  final body = pem
      .split('\n')
      .where((l) => !l.startsWith('-----') && l.trim().isNotEmpty)
      .map((l) => l.trim())
      .join();
  return base64.decode(body);
}

(int tag, int start, int len) _tl(Uint8List b, int p) {
  final tag = b[p++];
  var len = b[p++];
  if (len & 0x80 != 0) {
    final n = len & 0x7f;
    len = 0;
    for (var i = 0; i < n; i++) {
      len = (len << 8) | b[p++];
    }
  }
  return (tag, p, len);
}

Uint8List _stripZeros(Uint8List v) {
  var i = 0;
  while (i < v.length - 1 && v[i] == 0) {
    i++;
  }
  return Uint8List.sublistView(v, i);
}

/// Geeft [modulus, exponent] (big-endian, zonder voorloopnullen) uit een X.509-certificaat (DER).
List<Uint8List> rsaFromCertificate(Uint8List der) {
  final cert = _tl(der, 0); // Certificate
  final tbs = _tl(der, cert.$2); // tbsCertificate
  var q = tbs.$2;
  var c = _tl(der, q);
  if (c.$1 == 0xA0) q = c.$2 + c.$3; // versie overslaan
  // serienummer, algoritme, uitgever, geldigheid, onderwerp overslaan
  for (var i = 0; i < 5; i++) {
    c = _tl(der, q);
    q = c.$2 + c.$3;
  }
  final spki = _tl(der, q);
  final alg = _tl(der, spki.$2);
  final bits = _tl(der, alg.$2 + alg.$3); // BIT STRING
  final rsa = _tl(der, bits.$2 + 1); // eerste byte = ongebruikte bits
  final n = _tl(der, rsa.$2);
  final e = _tl(der, n.$2 + n.$3);
  return [
    _stripZeros(Uint8List.sublistView(der, n.$2, n.$2 + n.$3)),
    _stripZeros(Uint8List.sublistView(der, e.$2, e.$2 + e.$3)),
  ];
}
