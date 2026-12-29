import { basename, resolve } from 'node:path';
import { databaseUrl, pastaArquivos, pastaCopias, versao } from '../plataforma/config';
import { Aviso, conferir, copiar, restaurar, verificarUltima } from '../plataforma/copias';

const segundos = (ms: number) => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
const numero = (valor: string | undefined, padrao: number) => {
  const n = Number(valor || padrao);
  if (!Number.isInteger(n) || n < 1) throw new Aviso('Informe um número inteiro maior que zero.');
  return n;
};
async function iniciar() {
  const [comando, alvo] = process.argv.slice(2);
  const local = () => ({ url: databaseUrl(), arquivos: pastaArquivos() });
  if (comando === 'fazer') {
    const { destino, manifesto } = await copiar(
      local(),
      pastaCopias(),
      numero(process.env.COPIAS_MANTER, 14),
    );
    console.log(`Cópia gravada e conferida em ${destino}`);
    console.log(
      `${manifesto.tabelas.animais.linhas} fichas, ${manifesto.documentos.length} documentos, ` +
        `${manifesto.estoque.doses} doses, versão ${versao}, ${segundos(manifesto.duracaoMs)}.`,
    );
  } else if (comando === 'verificar') {
    const { ultima, manifesto } = await verificarUltima(pastaCopias(), numero(alvo, 26));
    console.log(`Última cópia íntegra: ${basename(ultima)}, versão ${manifesto.versao}.`);
  } else if (comando === 'restaurar') {
    if (!alvo) throw new Aviso('Informe a pasta da cópia.');
    const { manifesto, situacao, duracaoMs } = await restaurar(
      resolve(alvo),
      local(),
      process.env.BANCO_APP_USUARIO,
    );
    console.log(`Cópia de ${manifesto.inicio}, versão ${manifesto.versao}, restaurada e conferida.`);
    console.log(
      `${situacao.fichas} fichas, ${situacao.documentos} documentos, ${situacao.estoque.doses} doses, ` +
        `${situacao.estoque.divergentes} lotes divergentes.`,
    );
    console.log(`Duração: ${segundos(duracaoMs)}. Nenhuma sessão antiga foi mantida.`);
  } else if (comando === 'conferir') {
    const s = await conferir(local());
    console.log(
      `${s.fichas} fichas, ${s.documentos} documentos, ${s.estoque.doses} doses em saldo, ` +
        `${s.estoque.extrato} no extrato.`,
    );
    if (s.semRegistro.length)
      console.log(`${s.semRegistro.length} arquivos sem registro. Não afetam o uso.`);
    if (s.estoque.divergentes || s.ausentes.length)
      throw new Aviso(
        `Divergência: ${s.estoque.divergentes} lotes com saldo diferente do extrato e ` +
          `${s.ausentes.length} documentos ausentes ou alterados.`,
      );
  } else throw new Aviso('Use fazer, verificar, restaurar ou conferir.');
}
iniciar().catch((erro: unknown) => {
  // Só mensagens próprias vão para a saída. As demais podem conter dados.
  console.error(erro instanceof Aviso ? erro.message : 'Falha na operação. Confira banco e pastas.');
  process.exitCode = 1;
});
