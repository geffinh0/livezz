import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/config/application/config_controller.dart';
import '../../../core/errors/app_failure.dart';
import '../../../core/theme/tokens.dart';
import '../../../core/ui/app_bottom_sheet.dart';
import '../../../core/ui/app_button.dart';
import '../../../core/ui/app_text_field.dart';
import '../../../core/ui/test_id.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../auth/domain/password_rules.dart';
import '../../auth/domain/phone.dart';
import '../../auth/presentation/auth_widgets.dart';
import '../../auth/presentation/password_checklist.dart';
import '../application/account_methods_flow.dart';
import '../data/login_methods_api.dart';
import 'reauth_sheet.dart';

/// ENT15/ENT14: vincular telefone ou e-mail (código + senha). Se o servidor
/// pedir prova recente, abre a confirmação e tenta de novo com o mesmo código.
Future<bool> showLinkMethodSheet(
  BuildContext context,
  MethodType type,
  List<LinkedMethod> current,
) async {
  final l = AppLocalizations.of(context);
  final ok = await AppBottomSheet.show<bool>(
    context,
    title: type == MethodType.email ? l.accountsAddEmail : l.accountsAddPhone,
    builder: (_) => LinkMethodSheet(type: type, current: current),
  );
  return ok ?? false;
}

class LinkMethodSheet extends ConsumerStatefulWidget {
  const LinkMethodSheet({required this.type, required this.current, super.key});
  final MethodType type;
  final List<LinkedMethod> current;
  @override
  ConsumerState<LinkMethodSheet> createState() => _LinkMethodSheetState();
}

class _LinkMethodSheetState extends ConsumerState<LinkMethodSheet> {
  final _dest = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();
  String? _destination; // normalizado, depois de enviar o código
  int _expiresIn = 0;
  bool _busy = false;
  String? _fieldError;
  String? _error;

  bool get _isEmail => widget.type == MethodType.email;

  @override
  void dispose() {
    _dest.dispose();
    _password.dispose();
    _code.dispose();
    super.dispose();
  }

  Country _country() {
    final regions =
        ref.read(configControllerProvider).value?.allowedRegions ??
        const ['BR'];
    final list = countriesFor(regions);
    return list.isEmpty ? knownCountries.first : list.first;
  }

  Future<void> _send() async {
    final l = AppLocalizations.of(context);
    final dest = _isEmail
        ? _dest.text.trim().toLowerCase()
        : toE164(_country(), _dest.text);
    if (dest == null || (_isEmail && !looksLikeEmail(dest))) {
      setState(() => _fieldError = _isEmail ? l.emailInvalid : l.phoneInvalid);
      return;
    }
    if (_isEmail && passwordProblems(_password.text).isNotEmpty) {
      setState(() => _error = l.passwordWeak);
      return;
    }
    await _guarded(() async {
      final expires = await ref
          .read(accountMethodsFlowProvider)
          .sendLinkCode(widget.type, dest);
      setState(() {
        _destination = dest;
        _expiresIn = expires;
      });
    });
  }

  Future<void> _confirm() async {
    final flow = ref.read(accountMethodsFlowProvider);
    final dest = _destination!;
    Future<void> link() => _isEmail
        ? flow.linkEmail(dest, _code.text, _password.text)
        : flow.linkPhone(dest, _code.text);
    await _guarded(() async {
      try {
        await link();
      } on ReauthRequired catch (why) {
        if (!mounted) return;
        final ok = await showReauthSheet(context, why, widget.current);
        if (!ok) return;
        await link(); // mesmo código: o servidor confere a prova antes de usá-lo
      }
      if (mounted) Navigator.of(context).pop(true);
    });
  }

  Future<void> _guarded(Future<void> Function() op) async {
    final l = AppLocalizations.of(context);
    setState(() {
      _busy = true;
      _error = null;
      _fieldError = null;
    });
    try {
      await op();
    } on ApiFailure catch (e) {
      if (!mounted) return;
      setState(
        () => _error = e.code == 'conflito' && e.details['reason'] == 'em_uso'
            ? l.accountsInUse
            : authErrorText(l, e),
      );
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
    final step2 = _destination != null;
    return TestId(
      'link.sheet',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (!step2) ...[
            TestId(
              'link.destination',
              child: AppTextField(
                label: _isEmail ? l.emailLabel : l.phoneLabel,
                controller: _dest,
                error: _fieldError,
                showCounter: false,
                keyboardType: _isEmail
                    ? TextInputType.emailAddress
                    : TextInputType.phone,
                autofillHints: [
                  _isEmail
                      ? AutofillHints.email
                      : AutofillHints.telephoneNumberNational,
                ],
                inputFormatters: _isEmail
                    ? null
                    : [FilteringTextInputFormatter.digitsOnly],
                maxLength: _isEmail ? 254 : 15,
              ),
            ),
            if (_isEmail) ...[
              const SizedBox(height: AppSpace.md),
              TestId(
                'link.password',
                child: AppTextField(
                  label: l.passwordLabel,
                  controller: _password,
                  password: true,
                  showCounter: false,
                  maxLength: 128,
                  autofillHints: const [AutofillHints.newPassword],
                  onChanged: (_) => setState(() {}),
                ),
              ),
              PasswordChecklist(password: _password.text),
            ],
            AuthError(_error),
            const SizedBox(height: AppSpace.lg),
            TestId(
              'link.send',
              child: AppButton(
                label: l.actionSendCode,
                loading: _busy,
                onPressed: _send,
              ),
            ),
          ] else ...[
            Text(
              l.codeSentTo(
                _isEmail ? _destination! : maskForDisplay(_destination!),
                _expiresIn,
              ),
            ),
            const SizedBox(height: AppSpace.md),
            TestId(
              'link.code',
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
            AuthError(_error),
            const SizedBox(height: AppSpace.lg),
            TestId(
              'link.confirm',
              child: AppButton(
                label: l.actionConfirm,
                loading: _busy,
                onPressed: _confirm,
              ),
            ),
            // Destino errado ou código vencido: volta para trocar ou reenviar.
            TestId(
              'link.change',
              child: AppButton(
                label: l.linkChangeOrResend,
                variant: AppButtonVariant.text,
                onPressed: _busy
                    ? null
                    : () => setState(() {
                        _destination = null;
                        _code.clear();
                        _error = null;
                      }),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
