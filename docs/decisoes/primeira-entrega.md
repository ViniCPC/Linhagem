# Decisões da primeira entrega

A Sprint 1 é a unidade de entrega detalhada no manual. O teste das permissões usa fichas persistidas e permite que a equipe confira, desde o primeiro acesso, se o operador consegue registrar um animal e se o perfil de consulta fica restrito à leitura.

O e-mail identifica a conta no login. O UUID identifica o usuário na auditoria. O cadastro inicial de administrador ocorre no terminal. Alterações administrativas compartilham uma trava transacional no PostgreSQL para preservar o último administrador ativo, inclusive quando chegam ao mesmo tempo.

Para a demonstração, o brinco é texto com espaços externos removidos e letras convertidas para maiúsculas. A Sprint 2 substituiu a regra de exclusividade, conforme [ficha do animal](ficha-do-animal.md). A ficha mantém seu UUID e o histórico dos valores anteriores. Nascimento e nome aceitam ausência de informação.

A janela de inatividade é de 30 minutos e a duração máxima é de 8 horas. A fazenda pode reavaliar esses prazos após observar o uso dos aparelhos durante um turno.

## Fotografia da entrada

Imagem ilustrativa criada com a ferramenta integrada ImageGen e salva em `apps/web/public/pastagem.jpg`. O pedido usado na geração está abaixo.

> Use case: photorealistic-natural. Produce the photograph for a tall portrait image panel of a Brazilian Holstein dairy farm sign-in application. Premium editorial analog agricultural documentary photo, portrait 2:3 composition. Outdoors in gently rolling lush grass pasture at first light in southern Brazil. One striking real black and white Holstein dairy cow close to camera, visible from head to hooves occupying the middle-right half looking directly toward camera, a few smaller Holstein cows spaced naturally in middle distance on the left, low misty tree-covered hills on the horizon at 40% image height. Beautiful amber sunlight from the upper left through a light haze, muted olive green pasture, natural sepia-tinged film grain, weathered wooden fence posts. Balanced warm porcelain sky and rich shadowed pasture, beautiful contrast and detail. Keep bottom quarter quiet grass darker in shadow for eventual editorial typography overlay. Photographic, no graphics, no text, no frames, no watermark.
