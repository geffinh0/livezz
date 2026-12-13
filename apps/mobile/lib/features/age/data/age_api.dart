import '../../../core/http/api_client.dart';

enum AgeMethod {
  estimativaFacial('estimativa_facial'),
  documento('documento');

  const AgeMethod(this.wire);
  final String wire;
  static AgeMethod? fromWire(Object? v) =>
      values.where((m) => m.wire == v).firstOrNull;
}

enum AgeStatus {
  naoIniciada('nao_iniciada'),
  pendente('pendente'),
  aprovado('aprovado'),
  reprovado('reprovado'),
  expirado('expirado');

  const AgeStatus(this.wire);
  final String wire;
}

/// Situação da verificação (`GET /me/age-verification`). Decidida só pelo
/// servidor (ENT09); o app só mostra.
class AgeVerification {
  const AgeVerification({
    required this.status,
    this.reason,
    this.inReview = false,
    this.method,
  });

  factory AgeVerification.fromJson(Map<String, dynamic> j) => AgeVerification(
    // Situação desconhecida (servidor mais novo) vira "não iniciada".
    status:
        AgeStatus.values.where((s) => s.wire == j['status']).firstOrNull ??
        AgeStatus.naoIniciada,
    reason: j['reason'] as String?,
    inReview: j['inReview'] == true,
    method: AgeMethod.fromWire(j['method']),
  );

  final AgeStatus status;

  /// `precisa_documento`, `divergencia_data` ou `reprovado_provedor`.
  final String? reason;
  final bool inReview;
  final AgeMethod? method;
}

/// ENT09 (plano 1d; docs/API.md).
class AgeApi {
  AgeApi(this._api);
  final ApiClient _api;

  Future<AgeVerification> get() async => AgeVerification.fromJson(
    await _api.call((d) => d.get<Map<String, dynamic>>('/me/age-verification')),
  );

  /// Abre (ou reaproveita) a sessão no provedor e devolve a página dele.
  Future<Uri> start(AgeMethod method) async {
    final j = await _api.call(
      (d) => d.post<Map<String, dynamic>>(
        '/me/age-verification',
        data: {'method': method.wire},
      ),
    );
    return Uri.parse(j['redirectUrl'] as String);
  }
}
