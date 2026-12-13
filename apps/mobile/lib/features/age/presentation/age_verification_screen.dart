import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_symbols_icons/symbols.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_failure.dart';
import '../../../core/theme/tokens.dart';
import '../../../core/ui/app_button.dart';
import '../../../core/ui/state_views.dart';
import '../../../core/ui/test_id.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../auth/presentation/auth_widgets.dart';
import '../application/age_flow.dart';
import '../data/age_api.dart';
import 'age_provider_screen.dart';

/// ENT09: verificação forte de idade. Escolhe o método, abre a página do
/// provedor e mostra o resultado decidido pelo servidor.
class AgeVerificationScreen extends ConsumerStatefulWidget {
  const AgeVerificationScreen({super.key});
  @override
  ConsumerState<AgeVerificationScreen> createState() =>
      _AgeVerificationScreenState();
}

class _AgeVerificationScreenState extends ConsumerState<AgeVerificationScreen> {
  StreamSubscription<Object?>? _sub;
  AgeMethod? _busy;
  String? _error;

  @override
  void initState() {
    super.initState();
    // O resultado chega por evento; a tela relê a situação no servidor.
    _sub = ref
        .read(realtimeClientProvider)
        .on('age.verification.updated')
        .listen((_) => ref.invalidate(ageVerificationProvider));
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }

  bool _cameraBlocked = false;

  Future<void> _start(AgeMethod method) async {
    final l = AppLocalizations.of(context);
    setState(() {
      _busy = method;
      _error = null;
      _cameraBlocked = false;
    });
    try {
      // Os dois métodos usam a câmera na página do parceiro: pede antes.
      final camera = await ref.read(cameraAccessProvider)();
      if (!mounted) return;
      if (camera != CameraAccess.granted) {
        setState(() {
          _error = l.ageCameraNeeded;
          _cameraBlocked = camera == CameraAccess.blocked;
        });
        return;
      }
      final url = await ref.read(ageApiProvider).start(method);
      if (!mounted) return;
      if (!isAllowedProviderStart(url)) {
        setState(() => _error = l.errorUnknown);
        return;
      }
      await Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => AgeProviderScreen(url: url)),
      );
    } on ApiFailure catch (e) {
      if (mounted) {
        setState(
          () => _error = e.code == 'limite_excedido'
              ? l.ageLimitReached
              : authErrorText(l, e),
        );
      }
    } on Object catch (e) {
      if (mounted) setState(() => _error = authErrorText(l, e));
    } finally {
      if (mounted) {
        setState(() => _busy = null);
        // Na volta, a fonte da verdade é o servidor.
        ref.invalidate(ageVerificationProvider);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final state = ref.watch(ageVerificationProvider);
    return Scaffold(
      appBar: AppBar(title: Text(l.ageTitle)),
      body: TestId(
        'age',
        child: switch (state) {
          AsyncData(:final value) => _content(context, l, value),
          AsyncError(:final error) => StateView.forFailure(
            context,
            error,
            onRetry: () => ref.invalidate(ageVerificationProvider),
          ),
          _ => const StateView.loading(),
        },
      ),
    );
  }

  Widget _content(BuildContext context, AppLocalizations l, AgeVerification v) {
    final theme = Theme.of(context);
    final (String id, IconData icon, String title, String body) = switch (v) {
      AgeVerification(inReview: true) => (
        'review',
        Symbols.hourglass_top,
        l.ageReviewTitle,
        l.ageReviewBody,
      ),
      AgeVerification(status: AgeStatus.aprovado) => (
        'approved',
        Symbols.verified_user,
        l.ageApprovedTitle,
        l.ageApprovedBody,
      ),
      AgeVerification(status: AgeStatus.pendente) => (
        'pending',
        Symbols.pending,
        l.agePendingTitle,
        l.agePendingBody,
      ),
      AgeVerification(
        status: AgeStatus.reprovado,
        reason: 'precisa_documento',
      ) =>
        (
          'needs_document',
          Symbols.badge,
          l.ageNeedsDocumentTitle,
          l.ageNeedsDocumentBody,
        ),
      AgeVerification(status: AgeStatus.reprovado) => (
        'rejected',
        Symbols.error,
        l.ageRejectedTitle,
        l.ageRejectedBody,
      ),
      AgeVerification(status: AgeStatus.expirado) => (
        'expired',
        Symbols.timer_off,
        l.ageExpiredTitle,
        l.ageExpiredBody,
      ),
      _ => ('intro', Symbols.shield_person, l.ageIntroTitle, l.ageIntroBody),
    };
    final canStart =
        !v.inReview &&
        v.status != AgeStatus.aprovado &&
        v.status != AgeStatus.pendente;
    final documentFirst = v.reason == 'precisa_documento';
    Widget methodButton(AgeMethod m, {required bool primary}) => TestId(
      'age.start.${m.wire}',
      child: AppButton(
        label: m == AgeMethod.documento ? l.ageMethodDocument : l.ageMethodFace,
        variant: primary
            ? AppButtonVariant.primary
            : AppButtonVariant.secondary,
        loading: _busy == m,
        onPressed: _busy == null ? () => _start(m) : null,
      ),
    );
    return RefreshIndicator(
      onRefresh: () => ref.refresh(ageVerificationProvider.future),
      child: ListView(
        padding: const EdgeInsets.all(AppSpace.xl),
        children: [
          Icon(icon, size: AppSpace.xxl, color: theme.colorScheme.primary),
          const SizedBox(height: AppSpace.md),
          TestId(
            'age.status.$id',
            child: Semantics(
              header: true,
              child: Text(title, style: theme.textTheme.titleLarge),
            ),
          ),
          const SizedBox(height: AppSpace.sm),
          Text(body),
          const SizedBox(height: AppSpace.xl),
          if (canStart) ...[
            if (documentFirst) ...[
              methodButton(AgeMethod.documento, primary: true),
            ] else ...[
              methodButton(AgeMethod.estimativaFacial, primary: true),
              const SizedBox(height: AppSpace.sm),
              methodButton(AgeMethod.documento, primary: false),
            ],
            const SizedBox(height: AppSpace.md),
            Text(l.agePrivacyNote, style: theme.textTheme.bodyMedium),
          ],
          if (v.status == AgeStatus.pendente && !v.inReview)
            TestId(
              'age.continue',
              child: AppButton(
                label: l.ageContinue,
                loading: _busy != null,
                onPressed: _busy == null
                    ? () => _start(v.method ?? AgeMethod.estimativaFacial)
                    : null,
              ),
            ),
          AuthError(_error),
          if (_cameraBlocked)
            TestId(
              'age.camera.settings',
              child: AppButton(
                label: l.actionOpenSettings,
                variant: AppButtonVariant.text,
                onPressed: () => ref.read(openAppSettingsProvider)(),
              ),
            ),
        ],
      ),
    );
  }
}
