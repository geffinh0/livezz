import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../../app/providers.dart';
import '../../../core/theme/tokens.dart';
import '../../../core/ui/app_button.dart';
import '../../../core/ui/state_views.dart';
import '../../../core/ui/test_id.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../application/age_flow.dart';

/// Página do provedor de idade (ENT09). WebView presa ao domínio do provedor,
/// sem ponte JavaScript; fecha sozinha quando o servidor avisa o resultado
/// (`age.verification.updated`) ou quando a pessoa toca em "Voltar ao app".
class AgeProviderScreen extends ConsumerStatefulWidget {
  const AgeProviderScreen({required this.url, super.key});
  final Uri url;

  @override
  ConsumerState<AgeProviderScreen> createState() => _AgeProviderScreenState();
}

class _AgeProviderScreenState extends ConsumerState<AgeProviderScreen> {
  WebViewController? _controller;
  StreamSubscription<Object?>? _sub;
  bool _loading = true;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _sub = ref
        .read(realtimeClientProvider)
        .on('age.verification.updated')
        .listen((_) => _close());
    if (!ref.read(ageWebViewSupportedProvider)) return;
    final start = widget.url;
    _controller =
        WebViewController(
            // Só a câmera, e só para a página do provedor.
            onPermissionRequest: (r) =>
                r.types.contains(WebViewPermissionResourceType.camera)
                ? r.grant()
                : r.deny(),
          )
          // A página do provedor precisa de JavaScript; nenhuma ponte com o app.
          ..setJavaScriptMode(JavaScriptMode.unrestricted)
          ..setNavigationDelegate(
            NavigationDelegate(
              onNavigationRequest: (r) =>
                  isSameProviderOrigin(Uri.tryParse(r.url), start)
                  ? NavigationDecision.navigate
                  : NavigationDecision.prevent,
              onPageFinished: (_) {
                if (mounted) setState(() => _loading = false);
              },
              onWebResourceError: (e) {
                if ((e.isForMainFrame ?? true) && mounted) {
                  setState(() => _failed = true);
                }
              },
            ),
          )
          ..loadRequest(start);
  }

  void _close() {
    if (mounted && Navigator.of(context).canPop()) Navigator.of(context).pop();
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final controller = _controller;
    final Widget body;
    if (_failed) {
      body = StateView.offline(
        onRetry: () {
          setState(() {
            _failed = false;
            _loading = true;
          });
          controller?.loadRequest(widget.url);
        },
      );
    } else if (controller == null) {
      body = ListView(
        padding: const EdgeInsets.all(AppSpace.xl),
        children: [
          Text(l.ageProviderWebHint),
          const SizedBox(height: AppSpace.md),
          TestId('age.provider.url', child: Text(widget.url.toString())),
        ],
      );
    } else {
      body = Stack(
        children: [
          WebViewWidget(controller: controller),
          if (_loading) const StateView.loading(),
        ],
      );
    }
    return Scaffold(
      appBar: AppBar(title: Text(l.ageProviderTitle)),
      body: TestId('age.provider', child: body),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(AppSpace.lg),
          child: TestId(
            'age.provider.done',
            child: AppButton(
              label: l.ageProviderBack,
              variant: AppButtonVariant.secondary,
              onPressed: _close,
            ),
          ),
        ),
      ),
    );
  }
}
