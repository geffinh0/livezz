import 'dart:async';

import 'package:livezz_mobile/core/auth/token_source.dart';
import 'package:livezz_mobile/core/realtime/envelope.dart';
import 'package:livezz_mobile/core/realtime/realtime_client.dart';

/// Tempo real falso: o teste emite eventos com [emit].
class FakeRealtime extends RealtimeClient {
  FakeRealtime()
    : super(uri: Uri.parse('ws://x'), tokens: const NoTokenSource());
  final _events = StreamController<Envelope>.broadcast();
  @override
  Stream<Envelope> on(String type) =>
      _events.stream.where((e) => e.type == type);
  void emit(String type, Map<String, dynamic> data) => _events.add(
    Envelope(
      v: 1,
      id: '$type-${DateTime.now().microsecond}',
      type: type,
      ts: DateTime.now(),
      data: data,
    ),
  );
}
