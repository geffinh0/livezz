import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/tokens.dart';
import '../../../core/ui/app_bottom_sheet.dart';
import '../../../core/ui/app_button.dart';
import '../../../core/ui/app_text_field.dart';
import '../../../core/ui/test_id.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../auth/presentation/auth_widgets.dart';
import '../application/account_methods_flow.dart';
import '../data/login_methods_api.dart';

/// Pede prova recente (plano 1d). Em sessão estrita (Q-73), o método usado
/// para entrar não aparece como opção. Devolve true se confirmou.
Future<bool> showReauthSheet(
  BuildContext context,
  ReauthRequired why,
  List<LinkedMethod> methods,
) async {
  final l = AppLocalizations.of(context);
  final ok = await AppBottomSheet.show<bool>(
    context,
    title: l.reauthTitle,
    builder: (_) => ReauthSheet(why: why, methods: methods),
  );
  return ok ?? false;
}

class ReauthSheet extends ConsumerStatefulWidget {
  const ReauthSheet({required this.why, required this.methods, super.key});
  final ReauthRequired why;
  final List<LinkedMethod> methods;
  @override
  ConsumerState<ReauthSheet> createState() => _ReauthSheetState();
}

class _ReauthSheetState extends ConsumerState<ReauthSheet> {
  final _password = TextEditingController();
  final _code = TextEditingController();
  LinkedMethod? _codeTo;
  int _expiresIn = 0;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _password.dispose();
    _code.dispose();
    super.dispose();
  }

  Iterable<LinkedMethod> get _allowed => widget.methods.where(
    (m) => !widget.why.otherMethodRequired || m.id != widget.why.entryMethodId,
  );

  Future<void> _run(
    Future<void> Function() op, {
    bool closeOnSuccess = true,
  }) async {
    final l = AppLocalizations.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await op();
      if (!mounted) return;
      if (closeOnSuccess) Navigator.of(context).pop(true);
    } on Object catch (e) {
      if (!mounted) return;
      setState(() => _error = authErrorText(l, e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final flow = ref.read(accountMethodsFlowProvider);
    final hasPassword = _allowed.any((m) => m.type == MethodType.email);
    final codeTargets = _allowed
        .where((m) => m.type != MethodType.google)
        .toList();
    return TestId(
      'reauth.sheet',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            widget.why.otherMethodRequired
                ? l.reauthOtherMethod
                : l.reauthIntro,
          ),
          const SizedBox(height: AppSpace.lg),
          if (_codeTo == null) ...[
            if (hasPassword) ...[
              TestId(
                'reauth.password',
                child: AppTextField(
                  label: l.passwordLabel,
                  controller: _password,
                  password: true,
                  showCounter: false,
                  autofillHints: const [AutofillHints.password],
                ),
              ),
              const SizedBox(height: AppSpace.sm),
              TestId(
                'reauth.password.submit',
                child: AppButton(
                  label: l.reauthUsePassword,
                  loading: _busy,
                  onPressed: () =>
                      _run(() => flow.reauthWithPassword(_password.text)),
                ),
              ),
              const SizedBox(height: AppSpace.md),
            ],
            for (final m in codeTargets)
              TestId(
                'reauth.code.${m.type.name}',
                child: AppButton(
                  label: l.reauthCodeTo(m.masked),
                  variant: AppButtonVariant.secondary,
                  onPressed: _busy
                      ? null
                      : () => _run(() async {
                          final expires = await flow.sendReauthCode(m.id);
                          setState(() {
                            _codeTo = m;
                            _expiresIn = expires;
                          });
                        }, closeOnSuccess: false),
                ),
              ),
            if (!hasPassword && codeTargets.isEmpty) Text(l.reauthNoOption),
          ] else ...[
            Text(l.codeSentTo(_codeTo!.masked, _expiresIn)),
            const SizedBox(height: AppSpace.md),
            TestId(
              'reauth.code.input',
              child: AppTextField(
                label: l.codeLabel,
                controller: _code,
                keyboardType: TextInputType.number,
                maxLength: 6,
                showCounter: false,
                autofillHints: const [AutofillHints.oneTimeCode],
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                semanticsHint: l.codeSemantics,
              ),
            ),
            const SizedBox(height: AppSpace.md),
            TestId(
              'reauth.code.submit',
              child: AppButton(
                label: l.actionConfirm,
                loading: _busy,
                onPressed: () =>
                    _run(() => flow.reauthWithCode(_codeTo!.id, _code.text)),
              ),
            ),
            TestId(
              'reauth.code.back',
              child: AppButton(
                label: l.reauthOtherWay,
                variant: AppButtonVariant.text,
                onPressed: _busy
                    ? null
                    : () => setState(() {
                        _codeTo = null;
                        _code.clear();
                        _error = null;
                      }),
              ),
            ),
          ],
          AuthError(_error),
        ],
      ),
    );
  }
}
