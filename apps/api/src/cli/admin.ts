import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { Banco } from '../plataforma/banco';
import { NovoUsuario } from '../modulos/identidade/dto';
import { UsuariosService } from '../modulos/identidade/usuarios.service';
async function iniciar() {
  if (!process.stdin.isTTY) throw new Error('Abra um terminal interativo para definir a senha.');
  const { input, password } = await import('@inquirer/prompts');
  const nome = await input({ message: 'Nome do primeiro administrador' });
  const email = await input({ message: 'E-mail de acesso' });
  const senha = await password({ message: 'Senha (12 a 256 caracteres)', mask: true });
  const confirmacao = await password({ message: 'Confirme a senha', mask: true });
  if (senha !== confirmacao) throw new Error('A confirmação da senha é diferente.');
  const dto = plainToInstance(NovoUsuario, { nome, email, senha, perfil: 'ADMIN' });
  const erros = await validate(dto);
  if (erros.length) throw new Error('Confira o campo ' + erros[0].property + '.');
  const banco = new Banco();
  try {
    await new UsuariosService(banco).criar(dto);
    console.log('Administrador criado.');
  } finally {
    await banco.pool.end();
  }
}
iniciar().catch((erro: unknown) => {
  console.error(
    erro instanceof Error && !('query' in erro) ? erro.message : 'Falha ao criar o administrador.',
  );
  process.exitCode = 1;
});
