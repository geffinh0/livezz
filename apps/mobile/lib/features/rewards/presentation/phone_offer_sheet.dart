import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_symbols_icons/symbols.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/auth/auth_api.dart';
import '../../../core/theme/tokens.dart';
import '../../../core/ui/app_bottom_sheet.dart';
import '../../../core/ui/app_button.dart';
import '../../../core/ui/test_id.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../account/data/login_methods_api.dart';
import '../../account/presentation/link_method_sheet.dart';
import '../../auth/presentation/auth_widgets.dart';
import '../application/rewards_flow.dart';

/// ENT14: convite (uma vez) para quem entrou por e-mail/Google vincular um
/// telefone. O valor da recompensa vem do servidor. Depois de vincular, a tela
/// do presente (ENT13/ENT14) aparece sozinha com o que o servidor liberar.
Future<void> showPhoneOfferSheet(BuildContext context, AccountOffers offers) {
  final l = AppLocalizations.of(context);
  return AppBottomSheet.show<void>(
    context,
    title: l.phoneOfferTitle,
    builder: (_) => PhoneOfferSheet(offers: offers),
  );
}

class PhoneOfferSheet extends ConsumerStatefulWidget {
  const PhoneOfferSheet({required this.offers, super.key});
  final AccountOffers offers;
  @override
  ConsumerState<PhoneOfferSheet> createState() => _PhoneOfferSheetState();
}

class _PhoneOfferSheetState extends ConsumerState<PhoneOfferSheet> {
  bool _busy = false;
  String? _error;

  Future<void> _later() async {
    final l = AppLocalizations.of(context);
    setState(() => _busy = true);
    try {
      await ref.read(rewardsFlowProvider).dismissPhoneOffer();
      if (mounted) Navigator.of(context).pop();
    } on Object catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = authErrorText(l, e);
      });
    }
  }

  Future<void> _link() async {
    final navigator = Navigator.of(context);
    final linked = await showLinkMethodSheet(
      context,
      MethodType.telefone,
      const [],
    );
    if (linked && mounted) navigator.pop();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final coins = widget.offers.phoneOfferCoins;
    return TestId(
      'phoneOffer.sheet',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ExcludeSemantics(child: Icon(Symbols.smartphone, size: 48)),
          const SizedBox(height: AppSpace.md),
          Text(
            coins != null ? l.phoneOfferBodyReward(coins) : l.phoneOfferBody,
            textAlign: TextAlign.center,
          ),
          AuthError(_error),
          const SizedBox(height: AppSpace.xl),
          TestId(
            'phoneOffer.link',
            child: AppButton(
              label: l.accountsAddPhone,
              onPressed: _busy ? null : _link,
            ),
          ),
          TestId(
            'phoneOffer.later',
            child: AppButton(
              label: l.rewardsLater,
              variant: AppButtonVariant.text,
              loading: _busy,
              onPressed: _later,
            ),
          ),
        ],
      ),
    );
  }
}
