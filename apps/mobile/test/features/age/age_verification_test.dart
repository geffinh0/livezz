import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:livezz_mobile/app/providers.dart';
import 'package:livezz_mobile/core/auth/session.dart';
import 'package:livezz_mobile/core/config/data/key_value_store.dart';
import 'package:livezz_mobile/core/errors/app_failure.dart';
import 'package:livezz_mobile/core/ui/state_views.dart';
import 'package:livezz_mobile/features/age/application/age_flow.dart';
import 'package:livezz_mobile/features/age/data/age_api.dart';
import 'package:livezz_mobile/features/age/presentation/age_verification_screen.dart';
import 'package:livezz_mobile/features/settings/presentation/settings_screen.dart';
import 'package:livezz_mobile/l10n/generated/app_localizations.dart';
import 'package:material_ui/material_ui.dart';

import '../../helpers/fake_realtime.dart';
import '../../helpers/harness.dart';

/// API falsa: a situação é o que o "servidor" decidir.
class _Api implements AgeApi {
  AgeVerification current = const AgeVerification(
    status: AgeStatus.naoIniciada,
  );
  final started = <AgeMethod>[];
  ApiFailure? failStart;
  Uri url = Uri.parse('http://localhost:3000/__mock/age/p1');

  @override
  Future<AgeVerification> get() async => current;

  @override
  Future<Uri> start(AgeMethod method) async {
    started.add(method);
    final f = failStart;
    if (f != null) throw f;
    current = AgeVerification(status: AgeStatus.pendente, method: method);
    return url;
  }
}

final _pt = lookupAppLocalizations(const Locale('pt'));
final _en = lookupAppLocalizations(const Locale('en'));

void main() {
  late _Api api;
  late FakeRealtime rt;
  var camera = CameraAccess.granted;
  var settingsOpened = false;

  Future<void> show(
    WidgetTester t, {
    AgeVerification? initial,
    Locale locale = const Locale('pt'),
    double scale = 1,
  }) async {
    api = _Api();
    if (initial != null) api.current = initial;
    camera = CameraAccess.granted;
    settingsOpened = false;
    rt = FakeRealtime();
    await t.pumpWidget(
      harness(
        const AgeVerificationScreen(),
        locale: locale,
        textScale: scale,
        overrides: [
          ...testOverrides(StubAdapter((o) => jsonBody(200, sampleConfig()))),
          ageApiProvider.overrideWithValue(api),
          ageWebViewSupportedProvider.overrideWithValue(false),
          realtimeClientProvider.overrideWithValue(rt),
          cameraAccessProvider.overrideWithValue(() async => camera),
          openAppSettingsProvider.overrideWithValue(() async {
            settingsOpened = true;
            return true;
          }),
        ],
      ),
    );
    await t.pumpAndSettle();
  }

  Future<void> tapId(WidgetTester t, String id) async {
    await t.ensureVisible(find.bySemanticsIdentifier(id));
    await t.tap(find.bySemanticsIdentifier(id));
    await t.pumpAndSettle();
  }

  bool shows(String id) => find.bySemanticsIdentifier(id).evaluate().isNotEmpty;

  testWidgets('ENT09: escolhe o método, abre a página do provedor e o '
      'resultado chega por evento', (t) async {
    await show(t);
    expect(shows('age.status.intro'), isTrue);
    await tapId(t, 'age.start.estimativa_facial');
    expect(api.started, [AgeMethod.estimativaFacial]);
    // No web de teste (sem WebView), o endereço do provedor aparece.
    expect(shows('age.provider.url'), isTrue);
    // O servidor decide e avisa: a página fecha e a tela relê a situação.
    api.current = const AgeVerification(status: AgeStatus.aprovado);
    rt.emit('age.verification.updated', {'status': 'aprovado'});
    await t.pumpAndSettle();
    expect(shows('age.provider'), isFalse);
    expect(shows('age.status.approved'), isTrue);
    expect(shows('age.start.documento'), isFalse);
  });

  testWidgets('ENT09: voltar ao app relê a situação no servidor', (t) async {
    await show(t);
    await tapId(t, 'age.start.documento');
    await tapId(t, 'age.provider.done');
    expect(shows('age.status.pending'), isTrue);
    expect(shows('age.continue'), isTrue);
  });

  testWidgets('ENT09: estimativa baixa pede só o documento', (t) async {
    await show(
      t,
      initial: const AgeVerification(
        status: AgeStatus.reprovado,
        reason: 'precisa_documento',
      ),
    );
    expect(shows('age.status.needs_document'), isTrue);
    expect(shows('age.start.documento'), isTrue);
    expect(shows('age.start.estimativa_facial'), isFalse);
  });

  testWidgets('ENT09: em revisão não deixa tentar de novo', (t) async {
    await show(
      t,
      initial: const AgeVerification(
        status: AgeStatus.reprovado,
        reason: 'divergencia_data',
        inReview: true,
      ),
    );
    expect(shows('age.status.review'), isTrue);
    expect(shows('age.start.documento'), isFalse);
    expect(shows('age.continue'), isFalse);
  });

  testWidgets('ENT09: reprovado pelo provedor deixa tentar de novo', (t) async {
    await show(
      t,
      initial: const AgeVerification(
        status: AgeStatus.reprovado,
        reason: 'reprovado_provedor',
      ),
    );
    expect(shows('age.status.rejected'), isTrue);
    expect(shows('age.start.estimativa_facial'), isTrue);
  });

  testWidgets('ENT09: expirado deixa começar de novo', (t) async {
    await show(t, initial: const AgeVerification(status: AgeStatus.expirado));
    expect(shows('age.status.expired'), isTrue);
    expect(shows('age.start.documento'), isTrue);
  });

  testWidgets('ENT09: câmera negada não abre o provedor nem gasta tentativa', (
    t,
  ) async {
    await show(t);
    camera = CameraAccess.denied;
    await tapId(t, 'age.start.estimativa_facial');
    expect(api.started, isEmpty);
    expect(find.text(_pt.ageCameraNeeded), findsOneWidget);
    expect(shows('age.camera.settings'), isFalse);
  });

  testWidgets('ENT09: câmera bloqueada oferece abrir as configurações', (
    t,
  ) async {
    await show(t);
    camera = CameraAccess.blocked;
    await tapId(t, 'age.start.documento');
    expect(api.started, isEmpty);
    await tapId(t, 'age.camera.settings');
    expect(settingsOpened, isTrue);
  });

  testWidgets('ENT09: limite do dia mostra o motivo', (t) async {
    await show(t);
    api.failStart = const ApiFailure(status: 429, code: 'limite_excedido');
    await tapId(t, 'age.start.estimativa_facial');
    expect(find.text(_pt.ageLimitReached), findsOneWidget);
  });

  testWidgets('ENT09: endereço fora de http(s) não é aberto', (t) async {
    await show(t);
    api.url = Uri.parse('javascript:alert(1)');
    await tapId(t, 'age.start.estimativa_facial');
    expect(shows('age.provider'), isFalse);
    expect(find.text(_pt.errorUnknown), findsOneWidget);
  });

  testWidgets('ENT09: inglês com fonte 2x, sem estouro', (t) async {
    await show(t, locale: const Locale('en'), scale: 2);
    expect(find.text(_en.ageIntroTitle), findsOneWidget);
    expect(t.takeException(), isNull);
  });

  testWidgets('ENT09: erro de rede mostra a tela de erro', (t) async {
    api = _Api();
    rt = FakeRealtime();
    await t.pumpWidget(
      harness(
        const AgeVerificationScreen(),
        overrides: [
          ...testOverrides(StubAdapter((o) => jsonBody(200, sampleConfig()))),
          ageApiProvider.overrideWithValue(_FailingApi()),
          realtimeClientProvider.overrideWithValue(rt),
        ],
      ),
    );
    await t.pumpAndSettle();
    expect(find.text(_pt.ageIntroTitle), findsNothing);
    expect(find.byType(StateView), findsOneWidget);
  });

  for (final on in [true, false]) {
    testWidgets('ENT09: entrada nas Configurações ${on ? 'aparece' : 'some'} '
        'com a verificação ${on ? 'ligada' : 'desligada'}', (t) async {
      final config = sampleConfig()..['flags'] = {'ageVerification': on};
      await t.pumpWidget(
        harness(
          const SettingsScreen(),
          overrides: [
            ...testOverrides(StubAdapter((o) => jsonBody(200, config))),
            keyValueStoreProvider.overrideWithValue(MemoryStore()),
          ],
        ),
      );
      final c = ProviderScope.containerOf(t.element(find.byType(Scaffold)));
      c.read(sessionProvider.notifier).set(const Session(userId: 'u1'));
      await t.pump();
      await t.pump(const Duration(milliseconds: 50));
      expect(shows('settings.age'), on);
    });
  }
}

class _FailingApi implements AgeApi {
  @override
  Future<AgeVerification> get() async => throw const NetworkFailure();
  @override
  Future<Uri> start(AgeMethod method) async => throw const NetworkFailure();
}
