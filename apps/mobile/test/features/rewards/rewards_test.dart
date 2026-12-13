import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:livezz_mobile/core/auth/auth_api.dart';
import 'package:livezz_mobile/core/errors/app_failure.dart';
import 'package:livezz_mobile/features/rewards/application/rewards_flow.dart';
import 'package:livezz_mobile/features/rewards/data/rewards_api.dart';
import 'package:livezz_mobile/features/rewards/presentation/phone_offer_sheet.dart';
import 'package:livezz_mobile/features/rewards/presentation/rewards_sheet.dart';
import 'package:livezz_mobile/l10n/generated/app_localizations.dart';
import 'package:material_ui/material_ui.dart';

import '../../helpers/harness.dart';

class _Api implements RewardsApi {
  final calls = <String>[];
  final failures = <RewardKind, ApiFailure>{};
  final values = {RewardKind.welcome: 100, RewardKind.phoneLink: 50};

  @override
  Future<int> claim(RewardKind kind, String key) async {
    calls.add('${kind.wire}:$key');
    final f = failures[kind];
    if (f != null) throw f;
    return values[kind]!;
  }

  @override
  Future<void> dismissPhoneOffer() async => calls.add('dismiss');
}

final _pt = lookupAppLocalizations(const Locale('pt'));

void main() {
  test('offers: lê os valores do servidor (o app não calcula)', () {
    final o = AccountOffers.fromJson({
      'welcomeBonus': {'coins': 100},
      'phoneLinkReward': null,
      'phoneOffer': {'rewardCoins': 50},
    });
    expect(o.welcomeCoins, 100);
    expect(o.phoneLinkCoins, isNull);
    expect(o.phoneOffer, isTrue);
    expect(o.phoneOfferCoins, 50);
    expect(o.hasRewards, isTrue);
    expect(AccountOffers.fromJson(null).hasRewards, isFalse);
  });

  test(
    'resgate: repete a mesma chave depois de falha; "já recebido" não é erro',
    () async {
      final api = _Api();
      final c = ProviderContainer(
        overrides: [rewardsApiProvider.overrideWithValue(api)],
      );
      addTearDown(c.dispose);
      final flow = c.read(rewardsFlowProvider);
      api.failures[RewardKind.welcome] = const ApiFailure(
        status: 500,
        code: 'erro_interno',
      );
      await expectLater(
        flow.claimAll(welcome: true, phone: false),
        throwsA(isA<ApiFailure>()),
      );
      api.failures.clear();
      expect(await flow.claimAll(welcome: true, phone: false), 100);
      final keys = api.calls.map((c) => c.split(':').last).toList();
      expect(keys[0], keys[1]); // mesma chave na nova tentativa
      api.failures[RewardKind.welcome] = const ApiFailure(
        status: 409,
        code: 'conflito',
        details: {'reason': 'ja_recebido'},
      );
      expect(await flow.claimAll(welcome: true, phone: false), 0);
    },
  );

  Future<_Api> show(
    WidgetTester t,
    AccountOffers offers, {
    Locale locale = const Locale('pt'),
    double scale = 1,
  }) async {
    final api = _Api();
    await t.pumpWidget(
      harness(
        Scaffold(
          body: SingleChildScrollView(child: RewardsSheet(offers: offers)),
        ),
        locale: locale,
        textScale: scale,
        overrides: [
          ...testOverrides(StubAdapter((o) => jsonBody(200, sampleConfig()))),
          rewardsApiProvider.overrideWithValue(api),
        ],
      ),
    );
    await t.pump();
    return api;
  }

  testWidgets(
    'ENT13 + ENT14 (Q-79): uma tela com o total e o detalhe; um botão resgata os dois',
    (t) async {
      final api = await show(
        t,
        const AccountOffers(welcomeCoins: 100, phoneLinkCoins: 50),
      );
      expect(find.text(_pt.rewardsTotal(150)), findsOneWidget);
      expect(find.text(_pt.rewardsWelcome(100)), findsOneWidget);
      expect(find.text(_pt.rewardsPhone(50)), findsOneWidget);
      await t.tap(find.bySemanticsIdentifier('rewards.claim'));
      await t.pump();
      await t.pump();
      expect(api.calls.map((c) => c.split(':').first), [
        'phone_link',
        'welcome',
      ]);
      expect(find.text(_pt.rewardsDone(150)), findsOneWidget);
    },
  );

  testWidgets('ENT13: teto do dia mostra "tente mais tarde"', (t) async {
    final api = await show(t, const AccountOffers(welcomeCoins: 100));
    api.failures[RewardKind.welcome] = const ApiFailure(
      status: 429,
      code: 'limite_excedido',
      details: {'reason': 'teto_bonus'},
    );
    await t.tap(find.bySemanticsIdentifier('rewards.claim'));
    await t.pump();
    await t.pump();
    expect(find.text(_pt.rewardsCapped), findsOneWidget);
  });

  testWidgets('ENT13: inglês com fonte 2x não quebra', (t) async {
    await show(
      t,
      const AccountOffers(welcomeCoins: 100, phoneLinkCoins: 50),
      locale: const Locale('en'),
      scale: 2,
    );
    expect(t.takeException(), isNull);
  });

  testWidgets(
    'ENT14: convite mostra a recompensa do servidor; "Agora não" avisa o servidor',
    (t) async {
      final api = _Api();
      await t.pumpWidget(
        harness(
          const Scaffold(
            body: SingleChildScrollView(
              child: PhoneOfferSheet(
                offers: AccountOffers(phoneOffer: true, phoneOfferCoins: 50),
              ),
            ),
          ),
          overrides: [
            ...testOverrides(StubAdapter((o) => jsonBody(200, sampleConfig()))),
            rewardsApiProvider.overrideWithValue(api),
          ],
        ),
      );
      await t.pump();
      expect(find.text(_pt.phoneOfferBodyReward(50)), findsOneWidget);
      await t.tap(find.bySemanticsIdentifier('phoneOffer.later'));
      await t.pump();
      expect(api.calls, ['dismiss']);
    },
  );

  testWidgets(
    'ENT14: sem recompensa ligada, o convite fala só da proteção e do presente',
    (t) async {
      await t.pumpWidget(
        harness(
          const Scaffold(
            body: SingleChildScrollView(
              child: PhoneOfferSheet(offers: AccountOffers(phoneOffer: true)),
            ),
          ),
          locale: const Locale('en'),
          textScale: 2,
          overrides: [
            ...testOverrides(StubAdapter((o) => jsonBody(200, sampleConfig()))),
            rewardsApiProvider.overrideWithValue(_Api()),
          ],
        ),
      );
      await t.pump();
      expect(t.takeException(), isNull);
    },
  );
}
