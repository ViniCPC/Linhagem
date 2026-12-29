import { expect, test } from '@jest/globals';
import { normalizarBrinco } from '../../src/modulos/rebanho/dto';

import { conferirIdentidades } from '../../src/modulos/rebanho/genealogia';
test('S3-14 P0 | recusa o próprio animal e repetição de pai e mãe', () => {
  expect(() => conferirIdentidades('A', { paiId: 'A', maeId: null })).toThrow();
  expect(() => conferirIdentidades('A', { paiId: 'B', maeId: 'B' })).toThrow();
  expect(() => conferirIdentidades('A', { paiId: null, maeId: 'B' })).not.toThrow();
});
test('S2-02 P0 | normalização preserva zeros e distingue códigos', () => {
  expect([' ab07 ', '0047', '47'].map(normalizarBrinco)).toEqual(['AB07', '0047', '47']);
});
