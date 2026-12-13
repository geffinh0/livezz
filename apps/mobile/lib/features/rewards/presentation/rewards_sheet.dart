import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_symbols_icons/symbols.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/auth/auth_api.dart';
import '../../../core/errors/app_failure.dart';
import '../../../core/theme/tokens.dart';
import '../../../core/ui/app_bottom_sheet.dart';
import '../../../core/ui/app_button.dart';
import '../../../core/ui/test_id.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../auth/presentation/auth_widgets.dart';
import '../application/rewards_flow.dart';

/// ENT13 (+ ENT14, Q-79): uma tela só com o total e o detalhe; um botão
/// resgata tudo. Os valores são os que o servidor mandou.
Future<void> showRewardsSheet(BuildContext context, AccountOffers offers) {
  final l = AppLocalizations.of(context);
  return AppBottomSheet.show<void>(
    context,
    title: l.rewardsTitle,
    builder: (_) => RewardsSheet(offers: offers),
  );
}

class RewardsSheet extends ConsumerStatefulWidget {
  const RewardsSheet({required this.offers, super.key});
  final AccountOffers offers;
  @override
  ConsumerState<RewardsSheet> createState() => _RewardsSheetState();
}

class _RewardsSheetState extends ConsumerState<RewardsSheet> {
  bool _busy = false;
  int? _done;
  String? _error;

  Future<void> _claim() async {
    final l = AppLocalizations.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final total = await ref
          .read(rewardsFlowProvider)
          .claimAll(
            welcome: widget.offers.welcomeCoins != null,
            phone: widget.offers.phoneLinkCoins != null,
          );
      if (!mounted) return;
      setState(() => _done = total);
    } on ApiFailure catch (e) {
      if (!mounted) return;
      setState(
        () => _error = e.details['reason'] == 'teto_bonus'
            ? l.rewardsCapped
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
    final t = Theme.of(context).textTheme;
    final o = widget.offers;
    final total = (o.welcomeCoins ?? 0) + (o.phoneLinkCoins ?? 0);
    return TestId(
      'rewards.sheet',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const ExcludeSemantics(child: Icon(Symbols.redeem, size: 48)),
          const SizedBox(height: AppSpace.md),
          if (_done != null)
            TestId(
              'rewards.done',
              child: Semantics(
                liveRegion: true,
                child: Text(
                  l.rewardsDone(_done!),
                  style: t.titleMedium,
                  textAlign: TextAlign.center,
                ),
              ),
            )
          else ...[
            TestId(
              'rewards.total',
              child: Text(
                l.rewardsTotal(total),
                style: t.titleMedium,
                textAlign: TextAlign.center,
              ),
            ),
            // De onde vêm as moedas, sempre (uma ou as duas origens).
            const SizedBox(height: AppSpace.sm),
            if (o.welcomeCoins != null)
              Text(
                l.rewardsWelcome(o.welcomeCoins!),
                textAlign: TextAlign.center,
              ),
            if (o.phoneLinkCoins != null)
              Text(
                l.rewardsPhone(o.phoneLinkCoins!),
                textAlign: TextAlign.center,
              ),
          ],
          AuthError(_error),
          const SizedBox(height: AppSpace.xl),
          if (_done == null) ...[
            TestId(
              'rewards.claim',
              child: AppButton(
                label: l.rewardsClaim,
                loading: _busy,
                onPressed: _claim,
              ),
            ),
            TestId(
              'rewards.later',
              child: AppButton(
                label: l.rewardsLater,
                variant: AppButtonVariant.text,
                onPressed: _busy ? null : () => Navigator.of(context).pop(),
              ),
            ),
          ] else
            TestId(
              'rewards.close',
              child: AppButton(
                label: l.actionClose,
                onPressed: () => Navigator.of(context).pop(),
              ),
            ),
        ],
      ),
    );
  }
}
