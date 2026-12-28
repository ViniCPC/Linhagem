import { Banco } from '../plataforma/banco';
import { producao } from '../plataforma/config';
import { animais, auditoria } from '../plataforma/schema';
import { dataNaFazenda } from '../plataforma/tempo';

const nomes = ['Mimosa', 'Aurora', 'Estrela', 'Jabuticaba', 'Pintada', 'Serena', 'Boneca', 'Violeta'];
/** Fichas fictícias a partir do brinco 0501, com lacunas e nomes repetidos. O 0047 fica livre. */
export function gerarFichas(quantidade: number) {
  const hoje = new Date();
  return Array.from({ length: quantidade }, (_, i) => ({
    brinco: String(501 + i).padStart(4, '0'),
    nome: i % 5 === 4 ? null : nomes[i % nomes.length],
    sexo: i % 10 === 9 ? null : i % 10 === 8 ? ('M' as const) : ('F' as const),
    raca: 'HOLANDESA',
    nascimento: i % 4 === 3 ? null : dataNaFazenda(new Date(hoje.getTime() - (200 + i * 13) * 86400000)),
    arquivado: i % 20 === 19,
  }));
}
export function carregarFichas(banco: Banco, quantidade: number) {
  return banco.db.transaction(async (tx) => {
    const [existe] = await tx.select({ id: animais.id }).from(animais).limit(1);
    if (existe) throw new Error('A carga fictícia só roda em uma base sem animais.');
    const fichas = await tx.insert(animais).values(gerarFichas(quantidade)).returning();
    await tx.insert(auditoria).values(
      fichas.map((ficha) => ({
        entidade: 'animais',
        entidadeId: ficha.id,
        acao: 'CADASTRO',
        motivo: 'Carga fictícia',
        detalhes: { depois: ficha },
      })),
    );
    return fichas.length;
  });
}
async function iniciar() {
  const quantidade = Number(process.argv[2] ?? 10);
  if (producao) throw new Error('A carga fictícia não roda em produção.');
  if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 1000)
    throw new Error('Informe uma quantidade de 1 a 1000.');
  const banco = new Banco();
  try {
    console.log((await carregarFichas(banco, quantidade)) + ' fichas fictícias criadas.');
  } finally {
    await banco.pool.end();
  }
}
if (require.main === module)
  iniciar().catch((erro: unknown) => {
    console.error(
      erro instanceof Error && !('query' in erro) ? erro.message : 'Falha ao criar a carga fictícia.',
    );
    process.exitCode = 1;
  });
