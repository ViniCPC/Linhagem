import { CsvError, parse } from 'csv-parse/sync';
import { falha } from '../../plataforma/http';

export const limiteBytes = 256 * 1024;
export const limiteLinhas = 1000;
const obrigatorias = ['brinco', 'nome', 'sexo', 'nascimento'] as const;
const colunas = [...obrigatorias, 'raca'] as const;
export type Coluna = (typeof colunas)[number];
export type Valores = Record<Coluna, string>;
export type LinhaLida = { linha: number; valores: Valores; colunasDivergentes: boolean };

// O BOM faz o Excel reconhecer UTF-8.
export const modelo =
  '\ufeff' + colunas.join(';') + '\r\n' + '0047;Mimosa;F;2024-03-19;HOLANDESA' + '\r\n';

const invalido = (mensagem: string) => falha(400, 'ARQUIVO_INVALIDO', mensagem, 'arquivo');

/** Lê os campos como texto. Problemas de estrutura recusam o arquivo inteiro. */
export function lerCsv(conteudo: unknown): LinhaLida[] {
  if (!Buffer.isBuffer(conteudo) || !conteudo.length)
    throw invalido('Envie um arquivo CSV com o cabeçalho do modelo.');
  let texto: string;
  try {
    texto = new TextDecoder('utf-8', { fatal: true }).decode(conteudo);
  } catch {
    throw invalido('O arquivo não está em UTF-8. No Excel, salve como “CSV UTF-8”.');
  }
  if (texto.includes('\0')) throw invalido('O arquivo contém caracteres inválidos.');
  let registros: { record: string[]; raw: string; info: { lines: number } }[];
  try {
    registros = parse(texto.replace(/\r\n?/g, '\n'), {
      delimiter: ';',
      record_delimiter: '\n',
      info: true,
      raw: true,
      relax_column_count: true,
      skip_empty_lines: true,
      skip_records_with_empty_values: true,
      // Uma linha além do limite basta para recusar sem ler o restante.
      to: limiteLinhas + 2,
    }) as unknown as typeof registros;
  } catch (erro) {
    if (!(erro instanceof CsvError)) throw erro;
    const linha = typeof erro.lines === 'number' ? ` na linha ${erro.lines}` : '';
    throw invalido(`Aspas ou separadores inválidos${linha}. Confira o arquivo.`);
  }
  const [cabecalho, ...dados] = registros;
  const nomes = (cabecalho?.record ?? []).map((c) => c.trim().toLowerCase());
  if (
    new Set(nomes).size !== nomes.length ||
    obrigatorias.some((c) => !nomes.includes(c)) ||
    nomes.some((c) => !(colunas as readonly string[]).includes(c))
  )
    throw invalido(
      'O cabeçalho deve ser brinco;nome;sexo;nascimento, com raca opcional, separado por ponto e vírgula.',
    );
  if (!dados.length) throw invalido('O arquivo não tem animais.');
  if (dados.length > limiteLinhas) throw invalido(`Envie até ${limiteLinhas} animais por arquivo.`);
  return dados.map(({ record, raw, info }) => {
    const valor = (c: Coluna) => (nomes.includes(c) ? (record[nomes.indexOf(c)] ?? '').trim() : '');
    // info.lines indica o fim do registro. Desconte as quebras dentro de aspas.
    const internas = raw.replace(/^\n+|\n+$/g, '').split('\n').length - 1;
    return {
      linha: info.lines - internas,
      valores: {
        brinco: valor('brinco'),
        nome: valor('nome'),
        sexo: valor('sexo').toUpperCase(),
        nascimento: valor('nascimento'),
        raca: valor('raca').toUpperCase(),
      },
      colunasDivergentes: record.length !== nomes.length,
    };
  });
}
