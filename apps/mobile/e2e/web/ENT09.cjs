// ENT09 Verificação forte de idade: Configurações → Verificação de idade →
// estimativa pelo rosto → página do provedor (no web de teste, o endereço) →
// o provedor fake chama o webhook assinado → o resultado chega por evento.
const { flow } = require('./_lib.cjs');

flow('ENT09', async (t) => {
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
  t.check('explica e oferece os métodos', await t.visible('age.status.intro'));
  await t.shot('inicio');
  await t.tap('age.start.estimativa_facial');
  t.check('abre a página do provedor', await t.visible('age.provider.url', 10000));
  const url = (await t.page.locator('[flt-semantics-identifier="age.provider.url"]').textContent()).trim();
  t.check('endereço do provedor sem token', /\/__mock\/age\/[0-9a-f-]+$/.test(url));
  await t.shot('provedor');
  const id = url.split('/').pop();
  const r = await t.mock(`/__mock/age/${id}/complete`, { result: 'aprovado' });
  t.check('webhook assinado aceito', r.status === 204);
  t.check('página fecha sozinha com o evento', await t.gone('age.provider', 15000));
  t.check('idade confirmada', await t.visible('age.status.approved', 15000));
  t.check('sem botões de começar de novo', !(await t.visible('age.start.documento', 1500)));
  await t.shot('aprovada');
});
