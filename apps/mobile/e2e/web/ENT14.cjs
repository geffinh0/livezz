// ENT14 Vincular telefone com recompensa: conta nova por e-mail, com bônus
// ligado, recebe o convite; vincula o telefone e ganha numa tela só (Q-79)
// as duas: recompensa do telefone + boas-vindas. Erro: código errado não vincula.
const { flow } = require('./_lib.cjs');

flow('ENT14', async (t) => {
  await t.mock('/__mock/scenario/bonus-ligado');
  await t.open('/');
  await t.toMethods();
  await t.tap('entry.method.email');
  await t.button('Criar conta').first().click();
  await t.type('auth.email.input', 'tel.e2e@teste.local');
  await t.type('auth.password.input', 'Telefone2026x');
  await t.tap('auth.email.submit');
  await t.visible('auth.code', 20000);
  await t.type('auth.code.input', await t.outbox('tel.e2e@teste.local'));
  await t.visible('auth.terms', 20000);
  await t.tap('auth.terms.agree');
  await t.tap('auth.terms.accept');
  await t.completeOnboarding('Pessoa Telefone', 'pessoa.telefone');
  t.check('convite para vincular telefone', await t.visible('phoneOffer.sheet', 20000));
  await t.shot('convite');
  await t.tap('phoneOffer.link');
  await t.type('link.destination', '11988887777');
  await t.tap('link.send');
  await t.visible('link.code', 10000);
  await t.type('link.code', '000000');
  await t.tap('link.confirm');
  t.check('código errado mostra erro', await t.visible('auth.error', 10000));
  await t.clear('link.code');
  await t.type('link.code', await t.outbox('+5511988887777'));
  await t.tap('link.confirm');
  t.check('presente com as duas recompensas', await t.visible('rewards.total', 20000));
  await t.shot('presente-duplo');
  await t.tap('rewards.claim');
  t.check('resgatou', await t.visible('rewards.done', 10000));
});
