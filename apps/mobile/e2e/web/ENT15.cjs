// ENT15 Contas vinculadas: ver a lista mascarada e desvincular o telefone.
// Erro: o último jeito de entrar não pode ser removido.
const { flow } = require('./_lib.cjs');

flow('ENT15', async (t) => {
  await t.open('/');
  await t.toMethods();
  await t.tap('entry.method.email');
  await t.type('auth.email.input', 'ana@teste.local');
  await t.type('auth.password.input', 'TEST_ONLY_Ana2026');
  await t.tap('auth.email.submit');
  t.check('logada', await t.visible('tab.discover', 20000));
  await t.tap('nav.profile');
  await t.tap('tab.profile.settings');
  await t.tap('settings.accounts');
  t.check('lista com telefone e e-mail', (await t.visible('accounts.item.telefone')) && (await t.visible('accounts.item.email')));
  t.check('número mascarado (não aparece inteiro)', !(await t.text('900000001', 1500)));
  await t.shot('lista');
  await t.tap('accounts.remove.telefone');
  await t.page.getByRole('button', { name: /Desvincular|Unlink/ }).last().click();
  t.check('telefone desvinculado', await t.gone('accounts.item.telefone', 10000));
  await t.tap('accounts.remove.email');
  await t.page.getByRole('button', { name: /Desvincular|Unlink/ }).last().click();
  t.check('último jeito de entrar não sai (erro)', await t.visible('auth.error', 10000));
  t.check('e-mail continua', await t.visible('accounts.item.email'));
  await t.shot('ultimo');
});
