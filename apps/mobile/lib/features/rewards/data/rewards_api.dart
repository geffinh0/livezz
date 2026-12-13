import 'package:dio/dio.dart';

import '../../../core/http/api_client.dart';

enum RewardKind {
  welcome('welcome'),
  phoneLink('phone_link');

  const RewardKind(this.wire);
  final String wire;
}

/// `POST /rewards/claim` (plano 1d). Toda operação de valor leva
/// `Idempotency-Key` (ADR 0013); o valor vem do servidor.
class RewardsApi {
  RewardsApi(this._api);
  final ApiClient _api;

  Future<int> claim(RewardKind kind, String idempotencyKey) async {
    final j = await _api.call(
      (d) => d.post<Map<String, dynamic>>(
        '/rewards/claim',
        data: {'kind': kind.wire},
        options: Options(headers: {'Idempotency-Key': idempotencyKey}),
      ),
    );
    return j['coins'] as int;
  }

  Future<void> dismissPhoneOffer() =>
      _api.call((d) => d.post<Object?>('/me/phone-offer/dismiss'));
}
