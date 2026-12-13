// ENT15 Vincular telefone numa conta só com e-mail (código por SMS).
// Erro: código errado não vincula.
const { flow } = require('./_lib.cjs');

flow('ENT15-vincular', async (t) => {
  await t.open('/');
  await t.toMethods();
  await t.tap('entry.method.email');
  await t.type('auth.email.input', 'carla@teste.local');
  await t.type('auth.password.input', 'TEST_ONLY_Carla2026');
  await t.tap('auth.email.submit');
  t.check('logada', await t.visible('tab.discover', 20000));
  await t.tap('nav.profile');
  await t.tap('tab.profile.settings');
  await t.tap('settings.accounts');
  await t.tap('accounts.add.phone');
  await t.type('link.destination', '11977770000');
  await t.tap('link.send');
  t.check('pede o código', await t.visible('link.code', 10000));
  await t.type('link.code', '000000');
  await t.tap('link.confirm');
  t.check('código errado mostra erro', await t.visible('auth.error', 10000));
  await t.clear('link.code');
  await t.type('link.code', await t.outbox('+5511977770000'));
  await t.tap('link.confirm');
  t.check('telefone vinculado na lista', await t.visible('accounts.item.telefone', 15000));
  await t.shot('vinculado');
});
