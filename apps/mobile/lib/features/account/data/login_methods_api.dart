import '../../../core/http/api_client.dart';

enum MethodType { telefone, email, google }

class LinkedMethod {
  const LinkedMethod({
    required this.id,
    required this.type,
    required this.masked,
  });

  factory LinkedMethod.fromJson(Map<String, dynamic> j) => LinkedMethod(
    id: j['id'] as String,
    type: MethodType.values.byName(j['type'] as String),
    masked: j['masked'] as String,
  );

  final String id;
  final MethodType type;

  /// Já mascarado pelo servidor (dado 🔒).
  final String masked;
}

/// Contas vinculadas e reautenticação (ENT15, plano 1d; docs/API.md).
class LoginMethodsApi {
  LoginMethodsApi(this._api);
  final ApiClient _api;

  Future<List<LinkedMethod>> list() async {
    final j = await _api.call(
      (d) => d.get<Map<String, dynamic>>('/me/login-methods'),
    );
    return [
      for (final m in (j['items'] as List).cast<Map<String, dynamic>>())
        // Tipo desconhecido (servidor mais novo) é ignorado.
        if (MethodType.values.any((t) => t.name == m['type']))
          LinkedMethod.fromJson(m),
    ];
  }

  /// Devolve a validade do código em segundos (vem do servidor, RN-02).
  Future<int> sendLinkCode(MethodType type, String destination) async {
    final j = await _api.call(
      (d) => d.post<Map<String, dynamic>>(
        '/me/codes',
        data: {
          'purpose': 'link',
          'type': type.name,
          'destination': destination,
        },
      ),
    );
    return j['expiresInSeconds'] as int;
  }

  /// O servidor envia para o destino gravado do método (nunca um do app).
  Future<int> sendReauthCode(String methodId) async {
    final j = await _api.call(
      (d) => d.post<Map<String, dynamic>>(
        '/me/codes',
        data: {'purpose': 'reauth', 'methodId': methodId},
      ),
    );
    return j['expiresInSeconds'] as int;
  }

  Future<void> reauthWithPassword(String password) => _api.call(
    (d) => d.post<Object?>('/me/reauth', data: {'password': password}),
  );

  Future<void> reauthWithCode(String methodId, String code) => _api.call(
    (d) => d.post<Object?>(
      '/me/reauth',
      data: {'methodId': methodId, 'code': code},
    ),
  );

  Future<void> linkPhone(String e164, String code) => _api.call(
    (d) => d.post<Object?>(
      '/me/login-methods',
      data: {'type': 'telefone', 'destination': e164, 'code': code},
    ),
  );

  Future<void> linkEmail(String email, String code, String password) =>
      _api.call(
        (d) => d.post<Object?>(
          '/me/login-methods',
          data: {
            'type': 'email',
            'destination': email,
            'code': code,
            'password': password,
          },
        ),
      );

  Future<void> unlink(String id) =>
      _api.call((d) => d.delete<Object?>('/me/login-methods/$id'));
}
