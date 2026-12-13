import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/auth/session.dart';
import '../../../core/errors/app_failure.dart';
import '../data/login_methods_api.dart';

final loginMethodsApiProvider = Provider<LoginMethodsApi>(
  (ref) => LoginMethodsApi(ref.watch(apiClientProvider)),
);

/// Lista de métodos (recarregada depois de vincular/desvincular).
final linkedMethodsProvider = FutureProvider.autoDispose<List<LinkedMethod>>(
  (ref) => ref.read(loginMethodsApiProvider).list(),
  retry: (retryCount, error) => null,
);

/// O servidor pediu prova recente (403 reautenticacao_necessaria).
/// [entryMethodId]: em sessão estrita (Q-73), o método usado para entrar não serve.
class ReauthRequired implements Exception {
  const ReauthRequired({required this.otherMethodRequired, this.entryMethodId});
  final bool otherMethodRequired;
  final String? entryMethodId;
}

/// Contas vinculadas (ENT15). Converte `reautenticacao_necessaria` em
/// [ReauthRequired] para a tela pedir a prova e tentar de novo.
class AccountMethodsFlow {
  AccountMethodsFlow(this._ref);
  final Ref _ref;

  LoginMethodsApi get _api => _ref.read(loginMethodsApiProvider);

  Future<T> _guard<T>(Future<T> Function() op) async {
    try {
      return await op();
    } on ApiFailure catch (e) {
      if (e.code != 'reautenticacao_necessaria') rethrow;
      throw ReauthRequired(
        otherMethodRequired: e.details['otherMethodRequired'] == true,
        entryMethodId: e.details['entryMethodId'] as String?,
      );
    }
  }

  Future<void> _refresh() async {
    _ref.invalidate(linkedMethodsProvider);
    // Ofertas (ENT14) podem mudar ao vincular telefone.
    await _ref.read(sessionProvider.notifier).reloadMe();
  }

  Future<int> sendLinkCode(MethodType type, String destination) =>
      _api.sendLinkCode(type, destination);

  Future<void> linkPhone(String e164, String code) async {
    await _guard(() => _api.linkPhone(e164, code));
    await _refresh();
  }

  Future<void> linkEmail(String email, String code, String password) async {
    await _guard(() => _api.linkEmail(email, code, password));
    await _refresh();
  }

  Future<void> unlink(String id) async {
    await _guard(() => _api.unlink(id));
    await _refresh();
  }

  Future<int> sendReauthCode(String methodId) => _api.sendReauthCode(methodId);
  Future<void> reauthWithPassword(String password) =>
      _api.reauthWithPassword(password);
  Future<void> reauthWithCode(String methodId, String code) =>
      _api.reauthWithCode(methodId, code);
}

final accountMethodsFlowProvider = Provider<AccountMethodsFlow>(
  AccountMethodsFlow.new,
);
