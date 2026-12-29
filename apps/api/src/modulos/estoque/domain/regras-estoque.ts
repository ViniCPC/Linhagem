import { falha } from '../../../plataforma/http';
import type { SituacaoCusto, TipoMovimento } from '../../../plataforma/schema';
import type { TipoAvulso } from '../dto';

// Regras sem acesso ao banco. Quem chama já travou o lote e leu o que elas comparam.
const sinais: Record<TipoAvulso, 1 | -1> = {
  ENTRADA: 1,
  AJUSTE_ENTRADA: 1,
  SAIDA: -1,
  AJUSTE_SAIDA: -1,
};
/** O servidor define o sinal. A quantidade recebida é sempre positiva. */
export const variacaoDe = (tipo: TipoAvulso, quantidade: number) => sinais[tipo] * quantidade;
export const ehAjuste = (tipo: TipoAvulso) => tipo === 'AJUSTE_ENTRADA' || tipo === 'AJUSTE_SAIDA';

/** Custo desconhecido não tem valor. Doação custa zero. Os demais exigem o valor informado. */
export function conferirCusto(situacao: SituacaoCusto, centavos: number | null | undefined) {
  if (situacao === 'INFORMADO') {
    if (centavos == null)
      throw falha(400, 'CUSTO_INVALIDO', 'Informe o custo por dose.', 'custoCentavos');
    return centavos;
  }
  if (centavos)
    throw falha(400, 'CUSTO_INVALIDO', 'Esta situação de custo não aceita valor.', 'custoCentavos');
  return situacao === 'DOACAO' ? 0 : null;
}
/** Uma baixa exige saldo igual ao extrato. Uma entrada continua possível durante a divergência. */
export function conferirExtrato(saldo: number, soma: number) {
  if (soma !== saldo)
    throw falha(
      409,
      'SALDO_DIVERGENTE',
      'O saldo diverge do extrato. As baixas estão bloqueadas até a conferência física.',
    );
}
export function calcularSaldo(saldo: number, variacao: number) {
  const saldoApos = saldo + variacao;
  if (saldoApos < 0)
    throw falha(
      409,
      'SALDO_INSUFICIENTE',
      `O lote tem ${saldo} ${saldo === 1 ? 'dose' : 'doses'}. A operação precisa de ${-variacao}.`,
      'quantidade',
    );
  return saldoApos;
}
/** Ajuste que leva o extrato à contagem física. Nulo quando o extrato já está certo. */
export function ajusteDaContagem(contagem: number, soma: number) {
  const variacao = contagem - soma;
  if (!variacao) return null;
  const tipo: TipoMovimento = variacao > 0 ? 'AJUSTE_ENTRADA' : 'AJUSTE_SAIDA';
  return { tipo, variacao };
}
/** Só um lançamento avulso é estornado. A baixa de uma inseminação volta pelo cancelamento dela. */
export function conferirEstorno(original: { tipo: string; inseminacaoId: string | null }) {
  if (original.inseminacaoId)
    throw falha(
      409,
      'MOVIMENTO_DE_INSEMINACAO',
      'Esta baixa pertence a uma inseminação. Corrija a inseminação para devolver a dose.',
    );
  if (original.tipo === 'ESTORNO')
    throw falha(409, 'ESTORNO_DE_ESTORNO', 'Um estorno não é estornado. Registre um novo movimento.');
}
