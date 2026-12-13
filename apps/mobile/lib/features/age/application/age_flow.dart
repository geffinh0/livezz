import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../data/age_api.dart';

final ageApiProvider = Provider<AgeApi>(
  (ref) => AgeApi(ref.watch(apiClientProvider)),
);

final ageVerificationProvider = FutureProvider.autoDispose<AgeVerification>(
  (ref) => ref.read(ageApiProvider).get(),
);

/// WebView não roda no build web de teste (lá mostramos o endereço).
final ageWebViewSupportedProvider = Provider<bool>((_) => !kIsWeb);

/// A página do provedor só pode ser aberta em HTTPS (HTTP só em debug, para o
/// mock local). Sem token na URL: a sessão é presa ao usuário no servidor.
bool isAllowedProviderStart(Uri url) =>
    url.host.isNotEmpty &&
    (url.scheme == 'https' || (kDebugMode && url.scheme == 'http'));

/// Navegação presa ao domínio do provedor (mesmo esquema, host e porta).
bool isSameProviderOrigin(Uri? url, Uri start) =>
    url != null &&
    url.scheme == start.scheme &&
    url.host == start.host &&
    url.port == start.port;
