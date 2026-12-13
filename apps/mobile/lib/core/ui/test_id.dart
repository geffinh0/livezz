import 'package:material_ui/material_ui.dart';

/// Id estável para E2E (Maestro lê `Semantics.identifier` como resource-id no
/// Android) e para leitores de tela não anunciarem nada a mais.
class TestId extends StatelessWidget {
  const TestId(this.id, {required this.child, super.key});

  final String id;
  final Widget child;

  @override
  // A chave pelo id recria o nó de acessibilidade quando o id muda no mesmo
  // lugar da árvore: o Flutter web não atualiza o atributo de um nó
  // reaproveitado, e o leitor de tela/E2E ficaria com o id antigo.
  // Chave própria (registro) para não colidir com `ValueKey(id)` dos testes.
  Widget build(BuildContext context) => KeyedSubtree(
    key: ValueKey(('test-id', id)),
    child: Semantics(identifier: id, container: true, child: child),
  );
}
