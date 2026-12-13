// ENT13 Bônus de boas-vindas: com o bônus ligado, conta nova por telefone vê a
// tela do presente e resgata. Erro: servidor fora do ar no 1º resgate; a nova
// tentativa usa a mesma chave e credita uma vez só.
const { flow } = require('./_lib.cjs');

flow('ENT13', async (t) => {
  await t.mock('/__mock/scenario/bonus-ligado');
  await t.open('/');
  await t.newAccount('11955550101');
  await t.completeOnboarding('Pessoa Bônus', 'pessoa.bonus');
  t.check('Home com a tela do presente', await t.visible('rewards.sheet', 20000));
  t.check('mostra o valor do servidor', await t.visible('rewards.total'));
  await t.shot('presente');
  await t.mock('/__mock/scenario/erro-500');
  await t.tap('rewards.claim');
  t.check('erro no resgate aparece', await t.visible('auth.error', 10000));
  await t.mock('/__mock/scenario/erro-500', { active: false });
  await t.tap('rewards.claim');
  t.check('resgatou', await t.visible('rewards.done', 10000));
  await t.shot('resgatado');
});
