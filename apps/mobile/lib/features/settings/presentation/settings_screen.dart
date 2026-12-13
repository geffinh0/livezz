import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_symbols_icons/symbols.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/providers.dart';
import '../../../app/routes.dart';
import '../../../core/auth/session.dart';
import '../../../core/config/application/config_controller.dart';
import '../../../core/i18n/locales.dart';
import '../../../core/theme/tokens.dart';
import '../../../core/ui/test_id.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../auth/presentation/auth_widgets.dart';
import '../../onboarding/application/onboarding_flow.dart';

/// Configurações mínimas (plano 1c): Idioma (CFG14). As demais (CFG01–CFG13)
/// entram nas próximas fases.
class SettingsScreen extends ConsumerStatefulWidget {
  const SettingsScreen({super.key});
  @override
  ConsumerState<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends ConsumerState<SettingsScreen> {
  String? _error;

  Future<void> _change(Locale locale) async {
    final l = AppLocalizations.of(context);
    setState(() => _error = null);
    try {
      await ref.read(onboardingFlowProvider).changeLanguage(locale);
    } on Object catch (e) {
      // A troca local já valeu; só o servidor não soube (tenta de novo depois).
      if (mounted) setState(() => _error = authErrorText(l, e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final current = ref.watch(localeProvider).languageCode;
    final tenant = ref.watch(tenantProvider);
    String name(String code) =>
        code == 'en' ? l.languageEnglish : l.languagePortuguese;
    return Scaffold(
      appBar: AppBar(title: Text(l.settingsTitle)),
      body: TestId(
        'settings',
        child: ListView(
          children: [
            // ENT15: só com conta.
            if (ref.watch(sessionProvider) != null)
              TestId(
                'settings.accounts',
                child: ListTile(
                  leading: const Icon(Symbols.manage_accounts),
                  title: Text(l.accountsTitle),
                  trailing: const Icon(Icons.chevron_right), // espelha em RTL
                  onTap: () => context.push(Routes.linkedAccounts),
                ),
              ),
            // ENT09: com conta e com a verificação ligada pelo comprador.
            if (ref.watch(sessionProvider) != null &&
                (ref
                        .watch(configControllerProvider)
                        .value
                        ?.isEnabled('ageVerification') ??
                    false))
              TestId(
                'settings.age',
                child: ListTile(
                  leading: const Icon(Symbols.verified_user),
                  title: Text(l.ageTitle),
                  trailing: const Icon(Icons.chevron_right), // espelha em RTL
                  onTap: () => context.push(Routes.ageVerification),
                ),
              ),
            Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(
                AppSpace.lg,
                AppSpace.lg,
                AppSpace.lg,
                AppSpace.sm,
              ),
              child: Semantics(
                header: true,
                child: Text(
                  l.settingsLanguage,
                  style: Theme.of(context).textTheme.titleSmall,
                ),
              ),
            ),
            RadioGroup<String>(
              groupValue: current,
              onChanged: (code) {
                if (code != null) _change(Locale(code));
              },
              child: Column(
                children: [
                  for (final tag in tenant.supportedLocales)
                    TestId(
                      'settings.language.${localeFromTag(tag).languageCode}',
                      child: RadioListTile<String>(
                        value: localeFromTag(tag).languageCode,
                        title: Text(name(localeFromTag(tag).languageCode)),
                      ),
                    ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsetsDirectional.symmetric(
                horizontal: AppSpace.lg,
              ),
              child: AuthError(_error),
            ),
          ],
        ),
      ),
    );
  }
}
