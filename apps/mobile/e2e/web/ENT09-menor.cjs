// ENT09 → ENT10: a verificação detecta menor de idade; a conta é congelada,
// a sessão cai e o app mostra a tela de bloqueio (sem voltar ao app).
const { flow } = require('./_lib.cjs');

flow('ENT09-menor', async (t) => {
  await t.open('/');
  await t.toMethods();
  await t.tap('entry.method.email');
  await t.type('auth.email.input', 'ana@teste.local');
  await t.type('auth.password.input', 'TEST_ONLY_Ana2026');
  await t.tap('auth.email.submit');
  t.check('logada', await t.visible('tab.discover', 20000));
  await t.tap('nav.profile');
  await t.tap('tab.profile.settings');
  await t.tap('settings.age');
  await t.tap('age.start.estimativa_facial');
  await t.visible('age.provider.url', 10000);
  const url = await t.page.locator('[flt-semantics-identifier="age.provider.url"]').textContent();
  await t.mock(`/__mock/age/${url.trim().split('/').pop()}/complete`, { result: 'menor' });
  t.check('tela de bloqueio de menor', await t.visible('minor.blocked', 20000));
  t.check('mostra o protocolo', await t.visible('minor.blocked.protocol'));
  await t.shot('bloqueio');
  await t.open('/', { fresh: false });
  t.check('reabrir continua bloqueado', await t.visible('minor.blocked', 20000));
});
