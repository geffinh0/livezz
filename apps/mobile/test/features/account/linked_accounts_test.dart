import 'package:flutter_test/flutter_test.dart';
import 'package:livezz_mobile/core/errors/app_failure.dart';
import 'package:livezz_mobile/features/account/application/account_methods_flow.dart';
import 'package:livezz_mobile/features/account/data/login_methods_api.dart';
import 'package:livezz_mobile/features/account/presentation/link_method_sheet.dart';
import 'package:livezz_mobile/features/account/presentation/linked_accounts_screen.dart';
import 'package:livezz_mobile/features/account/presentation/reauth_sheet.dart';
import 'package:livezz_mobile/l10n/generated/app_localizations.dart';
import 'package:material_ui/material_ui.dart';

import '../../helpers/harness.dart';

/// API falsa: lista, e erros programáveis por operação.
class _Api implements LoginMethodsApi {
  List<LinkedMethod> methods = const [
    LinkedMethod(
      id: 'm-phone',
      type: MethodType.telefone,
      masked: '+55 •••••0001',
    ),
    LinkedMethod(
      id: 'm-mail',
      type: MethodType.email,
      masked: 'a•••@teste.local',
    ),
  ];
  final calls = <String>[];
  final failNext = <String, ApiFailure>{};

  Future<void> _op(String name) async {
    calls.add(name);
    final f = failNext.remove(name.split(':').first);
    if (f != null) throw f;
  }

  @override
  Future<List<LinkedMethod>> list() async => methods;
  @override
  Future<void> unlink(String id) => _op('unlink:$id');
  @override
  Future<void> reauthWithPassword(String password) => _op('reauthPassword');
  @override
  Future<int> sendReauthCode(String methodId) async {
    await _op('sendReauth:$methodId');
    return 45;
  }

  @override
  Future<void> reauthWithCode(String methodId, String code) =>
      _op('reauthCode:$methodId');
  @override
  Future<int> sendLinkCode(MethodType type, String destination) async {
    await _op('sendLink:$destination');
    return 45;
  }

  @override
  Future<void> linkPhone(String e164, String code) => _op('linkPhone:$e164');
  @override
  Future<void> linkEmail(String email, String code, String password) =>
      _op('linkEmail:$email');
}

final _pt = lookupAppLocalizations(const Locale('pt'));
const _reauth = ApiFailure(status: 403, code: 'reautenticacao_necessaria');

void main() {
  late _Api api;

  Future<void> show(
    WidgetTester t,
    Widget screen, {
    Locale locale = const Locale('pt'),
    double scale = 1,
  }) async {
    api = _Api();
    await t.pumpWidget(
      harness(
        screen,
        locale: locale,
        textScale: scale,
        overrides: [
          ...testOverrides(StubAdapter((o) => jsonBody(200, sampleConfig()))),
          loginMethodsApiProvider.overrideWithValue(api),
        ],
      ),
    );
    await t.pump();
    await t.pump();
  }

  Future<void> tapId(WidgetTester t, String id) async {
    await t.ensureVisible(find.bySemanticsIdentifier(id));
    await t.pump(const Duration(milliseconds: 300));
    await t.tap(find.bySemanticsIdentifier(id));
    await t.pumpAndSettle();
  }

  testWidgets('ENT15: lista mascarada vinda do servidor', (t) async {
    await show(t, const LinkedAccountsScreen());
    expect(find.text('+55 •••••0001'), findsOneWidget);
    expect(find.text('a•••@teste.local'), findsOneWidget);
    expect(
      find.bySemanticsIdentifier('accounts.add.phone'),
      findsNothing,
    ); // já tem telefone
  });

  testWidgets(
    'ENT15: desvincular pede confirmação, depois a prova, e tenta de novo',
    (t) async {
      await show(t, const LinkedAccountsScreen());
      api.failNext['unlink'] = _reauth;
      await tapId(t, 'accounts.remove.telefone');
      await t.tap(find.byKey(const ValueKey('dialog.confirm')));
      await t.pumpAndSettle();
      expect(find.bySemanticsIdentifier('reauth.sheet'), findsOneWidget);
      await t.enterText(
        find.descendant(
          of: find.bySemanticsIdentifier('reauth.password'),
          matching: find.byType(TextField),
        ),
        'senha',
      );
      await tapId(t, 'reauth.password.submit');
      expect(api.calls, ['unlink:m-phone', 'reauthPassword', 'unlink:m-phone']);
    },
  );

  testWidgets('ENT15: último método mostra o motivo', (t) async {
    await show(t, const LinkedAccountsScreen());
    api.failNext['unlink'] = const ApiFailure(
      status: 409,
      code: 'conflito',
      details: {'reason': 'ultimo_metodo'},
    );
    await tapId(t, 'accounts.remove.email');
    await t.tap(find.byKey(const ValueKey('dialog.confirm')));
    await t.pumpAndSettle();
    expect(find.text(_pt.accountsLastMethod), findsOneWidget);
  });

  testWidgets(
    'Q-73: em sessão estrita, o método de entrada não aparece como prova',
    (t) async {
      await show(t, const SizedBox());
      final methods = api.methods;
      await t.pumpWidget(
        harness(
          Scaffold(
            body: SingleChildScrollView(
              child: ReauthSheet(
                why: const ReauthRequired(
                  otherMethodRequired: true,
                  entryMethodId: 'm-phone',
                ),
                methods: methods,
              ),
            ),
          ),
          overrides: [
            ...testOverrides(StubAdapter((o) => jsonBody(200, sampleConfig()))),
            loginMethodsApiProvider.overrideWithValue(api),
          ],
        ),
      );
      await t.pump();
      expect(find.text(_pt.reauthOtherMethod), findsOneWidget);
      expect(find.bySemanticsIdentifier('reauth.code.telefone'), findsNothing);
      expect(find.bySemanticsIdentifier('reauth.code.email'), findsOneWidget);
    },
  );

  testWidgets(
    'ENT15: vincular telefone — número incompleto, depois código e "já é de outra conta"',
    (t) async {
      await show(t, const SizedBox());
      await t.pumpWidget(
        harness(
          Scaffold(
            body: SingleChildScrollView(
              child: LinkMethodSheet(
                type: MethodType.telefone,
                current: api.methods,
              ),
            ),
          ),
          overrides: [
            ...testOverrides(StubAdapter((o) => jsonBody(200, sampleConfig()))),
            loginMethodsApiProvider.overrideWithValue(api),
          ],
        ),
      );
      await t.pump();
      final dest = find.descendant(
        of: find.bySemanticsIdentifier('link.destination'),
        matching: find.byType(TextField),
      );
      await t.enterText(dest, '1191');
      await tapId(t, 'link.send');
      expect(find.text(_pt.phoneInvalid), findsOneWidget);
      await t.enterText(dest, '11977778888');
      await tapId(t, 'link.send');
      expect(api.calls.last, 'sendLink:+5511977778888');
      expect(find.textContaining('45'), findsOneWidget); // validade do servidor
      api.failNext['linkPhone'] = const ApiFailure(
        status: 409,
        code: 'conflito',
        details: {'reason': 'em_uso'},
      );
      await t.enterText(
        find.descendant(
          of: find.bySemanticsIdentifier('link.code'),
          matching: find.byType(TextField),
        ),
        '123456',
      );
      await tapId(t, 'link.confirm');
      expect(find.text(_pt.accountsInUse), findsOneWidget);
      // Número errado: volta para trocar (ou reenviar) sem fechar a folha.
      await tapId(t, 'link.change');
      expect(find.bySemanticsIdentifier('link.destination'), findsOneWidget);
      expect(find.bySemanticsIdentifier('link.code'), findsNothing);
    },
  );

  testWidgets('ENT15: e-mail com senha fraca não envia código', (t) async {
    await show(t, const SizedBox());
    await t.pumpWidget(
      harness(
        Scaffold(
          body: SingleChildScrollView(
            child: LinkMethodSheet(
              type: MethodType.email,
              current: api.methods,
            ),
          ),
        ),
        overrides: [
          ...testOverrides(StubAdapter((o) => jsonBody(200, sampleConfig()))),
          loginMethodsApiProvider.overrideWithValue(api),
        ],
      ),
    );
    await t.pump();
    await t.enterText(
      find.descendant(
        of: find.bySemanticsIdentifier('link.destination'),
        matching: find.byType(TextField),
      ),
      'novo@teste.local',
    );
    await t.enterText(
      find.descendant(
        of: find.bySemanticsIdentifier('link.password'),
        matching: find.byType(TextField),
      ),
      'fraca',
    );
    await tapId(t, 'link.send');
    expect(find.text(_pt.passwordWeak), findsOneWidget);
    expect(api.calls, isEmpty);
  });

  testWidgets('ENT15: inglês com fonte 2x não quebra', (t) async {
    await show(
      t,
      const LinkedAccountsScreen(),
      locale: const Locale('en'),
      scale: 2,
    );
    expect(t.takeException(), isNull);
  });
}
