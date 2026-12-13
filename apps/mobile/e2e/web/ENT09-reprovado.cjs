// ENT09 caminhos de erro: estimativa abaixo da margem pede documento (Q-78);
// documento com data diferente da declarada vai para revisão e não deixa
// tentar de novo (Q-70, Q-75).
const { flow } = require('./_lib.cjs');

async function providerId(t) {
  await t.visible('age.provider.url', 10000);
  const url = await t.page.locator('[flt-semantics-identifier="age.provider.url"]').textContent();
  return url.trim().split('/').pop();
}

flow('ENT09-reprovado', async (t) => {
  await t.open('/');
  await t.toMethods();
  await t.tap('entry.method.email');
  await t.type('auth.email.input', 'carla@teste.local');
  await t.type('auth.password.input', 'TEST_ONLY_Carla2026');
  await t.tap('auth.email.submit');
  t.check('logada', await t.visible('tab.discover', 20000));
  await t.tap('nav.profile');
  await t.tap('tab.profile.settings');
  await t.tap('settings.age');
  await t.tap('age.start.estimativa_facial');
  await t.mock(`/__mock/age/${await providerId(t)}/complete`, { result: 'estimativa_baixa' });
  t.check('pede o documento', await t.visible('age.status.needs_document', 15000));
  t.check('só o documento é oferecido', !(await t.visible('age.start.estimativa_facial', 1500)));
  await t.shot('precisa-documento');
  await t.tap('age.start.documento');
  await t.mock(`/__mock/age/${await providerId(t)}/complete`, { result: 'divergente' });
  t.check('vai para revisão', await t.visible('age.status.review', 15000));
  t.check('não deixa tentar de novo', !(await t.visible('age.start.documento', 1500)));
  await t.shot('revisao');
});
