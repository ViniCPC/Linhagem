import { expect, test } from '@jest/globals';
import { HttpException } from '@nestjs/common';
import {
  ajusteDaContagem,
  calcularSaldo,
  conferirCusto,
  conferirEstorno,
  conferirExtrato,
  ehAjuste,
  variacaoDe,
} from '../../src/modulos/estoque/domain/regras-estoque';

const codigo = (acao: () => unknown) => {
  try {
    acao();
  } catch (e) {
    if (e instanceof HttpException) return (e.getResponse() as { codigo: string }).codigo;
    throw e;
  }
  return null;
};
test('o tipo define o sinal e só os ajustes exigem administrador', () => {
  const tipos = ['ENTRADA', 'SAIDA', 'AJUSTE_ENTRADA', 'AJUSTE_SAIDA'] as const;
  expect(tipos.map((t) => variacaoDe(t, 3))).toEqual([3, -3, 3, -3]);
  expect(tipos.map(ehAjuste)).toEqual([false, false, true, true]);
});
test('custo desconhecido, informado e doação', () => {
  expect(conferirCusto('DESCONHECIDO', undefined)).toBeNull();
  expect(conferirCusto('DOACAO', null)).toBe(0);
  expect(conferirCusto('INFORMADO', 0)).toBe(0);
  expect(codigo(() => conferirCusto('INFORMADO', null))).toBe('CUSTO_INVALIDO');
  expect(codigo(() => conferirCusto('DOACAO', 100))).toBe('CUSTO_INVALIDO');
});
test('a última dose sai e a seguinte é recusada', () => {
  expect(calcularSaldo(1, -1)).toBe(0);
  expect(codigo(() => calcularSaldo(0, -1))).toBe('SALDO_INSUFICIENTE');
  expect(codigo(() => conferirExtrato(7, 7))).toBeNull();
  expect(codigo(() => conferirExtrato(7, 6))).toBe('SALDO_DIVERGENTE');
});
test('a contagem física gera só o ajuste que falta no extrato', () => {
  expect(ajusteDaContagem(8, 7)).toEqual({ tipo: 'AJUSTE_ENTRADA', variacao: 1 });
  expect(ajusteDaContagem(5, 7)).toEqual({ tipo: 'AJUSTE_SAIDA', variacao: -2 });
  expect(ajusteDaContagem(7, 7)).toBeNull();
});
test('estorno e baixa de inseminação não são estornados', () => {
  expect(codigo(() => conferirEstorno({ tipo: 'SAIDA', inseminacaoId: null }))).toBeNull();
  expect(codigo(() => conferirEstorno({ tipo: 'ESTORNO', inseminacaoId: null }))).toBe(
    'ESTORNO_DE_ESTORNO',
  );
  expect(codigo(() => conferirEstorno({ tipo: 'SAIDA', inseminacaoId: 'a' }))).toBe(
    'MOVIMENTO_DE_INSEMINACAO',
  );
});
