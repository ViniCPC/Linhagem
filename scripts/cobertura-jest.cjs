// Grava a cobertura do Jest no formato do V8, o mesmo que o Node usa em NODE_V8_COVERAGE.
// Assim o c8 soma as execuções dos dois executores antes de calcular os percentuais.
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const pasta = 'coverage/tmp';
module.exports = class CoberturaJest {
  onTestResult(_teste, resultado) {
    const scripts = (resultado.v8Coverage ?? []).map(({ codeTransformResult, result }) => {
      // O Jest envolve cada módulo em uma função. O Node informa as posições sem esse prefixo.
      const prefixo = codeTransformResult?.wrapperLength ?? 0;
      const tamanho = readFileSync(result.url, 'utf8').length;
      const posicao = (n) => Math.min(Math.max(n - prefixo, 0), tamanho);
      return {
        scriptId: result.scriptId,
        url: pathToFileURL(result.url).href,
        functions: result.functions
          .filter((f) => f.functionName !== 'Object.<anonymous>')
          .map((f) => ({
            ...f,
            ranges: f.ranges.map((r) => ({
              ...r,
              startOffset: posicao(r.startOffset),
              endOffset: posicao(r.endOffset),
            })),
          })),
      };
    });
    if (!scripts.length) return;
    mkdirSync(pasta, { recursive: true });
    writeFileSync(
      join(pasta, `coverage-jest-${randomUUID()}.json`),
      JSON.stringify({ result: scripts }),
    );
  }
};
