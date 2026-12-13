import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';

import '../../../app/providers.dart';
import '../../../core/auth/session.dart';
import '../../../core/errors/app_failure.dart';
import '../data/rewards_api.dart';

final rewardsApiProvider = Provider<RewardsApi>(
  (ref) => RewardsApi(ref.watch(apiClientProvider)),
);

/// Resgate dos bônus (ENT13, ENT14). A chave de idempotência de cada tipo é
/// criada uma vez e reaproveitada nas tentativas: repetir nunca credita duas vezes.
class RewardsFlow {
  RewardsFlow(this._ref);
  final Ref _ref;
  final _keys = <RewardKind, String>{};

  /// Resgata o que o servidor ofereceu (Q-79: as duas de uma vez). Devolve o
  /// total creditado. "Já recebido" conta como sucesso (nada a fazer).
  Future<int> claimAll({required bool welcome, required bool phone}) async {
    final api = _ref.read(rewardsApiProvider);
    var total = 0;
    for (final (kind, wanted) in [
      (RewardKind.phoneLink, phone),
      (RewardKind.welcome, welcome),
    ]) {
      if (!wanted) continue;
      final key = _keys.putIfAbsent(kind, () => const Uuid().v4());
      try {
        total += await api.claim(kind, key);
      } on ApiFailure catch (e) {
        if (e.code != 'conflito' || e.details['reason'] != 'ja_recebido') {
          rethrow;
        }
      }
      _keys.remove(kind);
    }
    await _ref.read(sessionProvider.notifier).reloadMe();
    return total;
  }

  Future<void> dismissPhoneOffer() async {
    await _ref.read(rewardsApiProvider).dismissPhoneOffer();
    await _ref.read(sessionProvider.notifier).reloadMe();
  }
}

final rewardsFlowProvider = Provider<RewardsFlow>(RewardsFlow.new);
