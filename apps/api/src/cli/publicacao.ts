type Item = { item: string; ok: boolean; obtido: string };
/** Percorre a versão publicada como um navegador faria. Entra, consulta, sai e tenta voltar. */
export async function verificarPublicacao(url: string, email: string, senha: string, origem = url) {
  const itens: Item[] = [];
  const anotar = (item: string, ok: boolean, obtido: string | number | null) =>
    itens.push({ item, ok, obtido: String(obtido) });
  const pedir = (rota: string, opcoes: RequestInit = {}) =>
    fetch(url + rota, { redirect: 'manual', ...opcoes });
  anotar('Endereço usa HTTPS', new URL(origem).protocol === 'https:', new URL(origem).protocol);
  const saude = await pedir('/api/v1/saude');
  anotar('Aplicação e banco disponíveis', saude.status === 200, saude.status);
  const pagina = await pedir('/painel');
  anotar(
    'Tela com política de conteúdo',
    pagina.status === 200 && !!pagina.headers.get('content-security-policy'),
    pagina.status,
  );
  const visitante = await pedir('/api/v1/animais');
  anotar('Visitante sem acesso às fichas', visitante.status === 401, visitante.status);
  const desafio = await pedir('/api/v1/auth/csrf');
  const { csrfToken } = (await desafio.json()) as { csrfToken: string };
  const entrada = await pedir('/api/v1/auth/login', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: origem,
      cookie: desafio.headers.getSetCookie()[0]?.split(';')[0] ?? '',
      'x-csrf-token': csrfToken,
    },
    body: JSON.stringify({ email, senha }),
  });
  anotar('Entrada com a conta informada', entrada.status === 200, entrada.status);
  if (entrada.status !== 200) return itens;
  const cookie = entrada.headers.getSetCookie().find((c) => c.startsWith('__Host-rebanho=')) ?? '';
  const seguro = ['Secure', 'HttpOnly', 'SameSite=Lax'].filter((parte) => cookie.includes(parte));
  anotar('Cookie de sessão protegido', seguro.length === 3, seguro.join(', ') || 'ausente');
  const sessao = { cookie: cookie.split(';')[0] };
  const painel = await pedir('/api/v1/painel', { headers: sessao });
  anotar('Painel responde', painel.status === 200, painel.status);
  anotar('Versão publicada', !!painel.headers.get('x-versao'), painel.headers.get('x-versao'));
  const saida = await pedir('/api/v1/auth/logout', {
    method: 'POST',
    headers: {
      ...sessao,
      origin: origem,
      'x-csrf-token': entrada.headers.get('x-csrf-token') ?? '',
    },
  });
  anotar('Saída', saida.status === 204, saida.status);
  const volta = await pedir('/api/v1/auth/eu', { headers: sessao });
  anotar('Sessão encerrada não volta', volta.status === 401, volta.status);
  return itens;
}
async function iniciar() {
  const endereco = process.argv[2];
  if (!endereco || !process.stdin.isTTY)
    throw new Error('Informe o endereço publicado e use um terminal interativo.');
  const { input, password } = await import('@inquirer/prompts');
  const email = await input({ message: 'E-mail de uma conta do piloto' });
  const senha = await password({ message: 'Senha', mask: true });
  const itens = await verificarPublicacao(new URL(endereco).origin, email, senha);
  for (const { item, ok, obtido } of itens) console.log(`${ok ? 'OK   ' : 'FALHA'} ${item}: ${obtido}`);
  if (itens.some((i) => !i.ok)) process.exitCode = 1;
}
if (require.main === module)
  iniciar().catch((erro: unknown) => {
    console.error(
      erro instanceof TypeError
        ? 'Não foi possível conectar. Confira o endereço e o certificado.'
        : (erro as Error).message,
    );
    process.exitCode = 1;
  });
