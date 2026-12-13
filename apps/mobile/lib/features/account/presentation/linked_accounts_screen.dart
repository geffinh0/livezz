import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_symbols_icons/symbols.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/errors/app_failure.dart';
import '../../../core/theme/tokens.dart';
import '../../../core/ui/app_button.dart';
import '../../../core/ui/app_dialog.dart';
import '../../../core/ui/app_toast.dart';
import '../../../core/ui/state_views.dart';
import '../../../core/ui/test_id.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../auth/presentation/auth_widgets.dart';
import '../application/account_methods_flow.dart';
import '../data/login_methods_api.dart';
import 'link_method_sheet.dart';
import 'reauth_sheet.dart';

/// ENT15: ver, vincular e desvincular os jeitos de entrar na conta.
class LinkedAccountsScreen extends ConsumerStatefulWidget {
  const LinkedAccountsScreen({super.key});
  @override
  ConsumerState<LinkedAccountsScreen> createState() =>
      _LinkedAccountsScreenState();
}

class _LinkedAccountsScreenState extends ConsumerState<LinkedAccountsScreen> {
  String? _error;

  String _typeName(AppLocalizations l, MethodType t) => switch (t) {
    MethodType.telefone => l.accountsTypePhone,
    MethodType.email => l.accountsTypeEmail,
    MethodType.google => l.accountsTypeGoogle,
  };

  IconData _icon(MethodType t) => switch (t) {
    MethodType.telefone => Symbols.smartphone,
    MethodType.email => Symbols.mail,
    MethodType.google => Symbols.account_circle,
  };

  Future<void> _remove(LinkedMethod m, List<LinkedMethod> all) async {
    final l = AppLocalizations.of(context);
    final ok = await AppDialog.confirm(
      context,
      title: l.accountsRemoveTitle(m.masked),
      message: l.accountsRemoveBody,
      confirmLabel: l.accountsRemove,
      destructive: true,
    );
    if (!ok || !mounted) return;
    final flow = ref.read(accountMethodsFlowProvider);
    setState(() => _error = null);
    try {
      try {
        await flow.unlink(m.id);
      } on ReauthRequired catch (why) {
        if (!mounted) return;
        if (!await showReauthSheet(context, why, all)) return;
        await flow.unlink(m.id);
      }
    } on ApiFailure catch (e) {
      if (!mounted) return;
      setState(
        () => _error =
            e.code == 'conflito' && e.details['reason'] == 'ultimo_metodo'
            ? l.accountsLastMethod
            : authErrorText(l, e),
      );
    } on Object catch (e) {
      if (!mounted) return;
      setState(() => _error = authErrorText(l, e));
    }
  }

  Future<void> _add(MethodType type, List<LinkedMethod> all) async {
    final l = AppLocalizations.of(context);
    if (await showLinkMethodSheet(context, type, all) && mounted) {
      AppToast.show(context, l.accountsLinked);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final methods = ref.watch(linkedMethodsProvider);
    return Scaffold(
      appBar: AppBar(title: Text(l.accountsTitle)),
      body: TestId(
        'accounts',
        child: switch (methods) {
          AsyncData(:final value) => ListView(
            padding: const EdgeInsetsDirectional.symmetric(
              vertical: AppSpace.md,
            ),
            children: [
              Padding(
                padding: const EdgeInsetsDirectional.symmetric(
                  horizontal: AppSpace.lg,
                ),
                child: Text(l.accountsIntro),
              ),
              for (final m in value)
                TestId(
                  'accounts.item.${m.type.name}',
                  child: ListTile(
                    leading: Icon(_icon(m.type)),
                    title: Text(_typeName(l, m.type)),
                    subtitle: Text(m.masked),
                    trailing: TestId(
                      'accounts.remove.${m.type.name}',
                      child: IconButton(
                        // Rótulo com o método: cada botão é distinguível no leitor de tela.
                        tooltip: l.accountsRemoveA11y(m.masked),
                        icon: const Icon(Symbols.link_off),
                        onPressed: () => _remove(m, value),
                      ),
                    ),
                  ),
                ),
              Padding(
                padding: const EdgeInsetsDirectional.symmetric(
                  horizontal: AppSpace.lg,
                ),
                child: AuthError(_error),
              ),
              const SizedBox(height: AppSpace.lg),
              if (!value.any((m) => m.type == MethodType.telefone))
                Padding(
                  padding: const EdgeInsetsDirectional.symmetric(
                    horizontal: AppSpace.lg,
                  ),
                  child: TestId(
                    'accounts.add.phone',
                    child: AppButton(
                      label: l.accountsAddPhone,
                      variant: AppButtonVariant.secondary,
                      onPressed: () => _add(MethodType.telefone, value),
                    ),
                  ),
                ),
              if (!value.any((m) => m.type == MethodType.email))
                Padding(
                  padding: const EdgeInsetsDirectional.fromSTEB(
                    AppSpace.lg,
                    AppSpace.sm,
                    AppSpace.lg,
                    0,
                  ),
                  child: TestId(
                    'accounts.add.email',
                    child: AppButton(
                      label: l.accountsAddEmail,
                      variant: AppButtonVariant.secondary,
                      onPressed: () => _add(MethodType.email, value),
                    ),
                  ),
                ),
            ],
          ),
          AsyncError(:final error) => StateView.forFailure(
            context,
            error,
            onRetry: () => ref.invalidate(linkedMethodsProvider),
          ),
          _ => const StateView.loading(),
        },
      ),
    );
  }
}
