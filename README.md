# 💞 Casalzinho Fit

Plataforma gamificada de saúde e condicionamento para o casal: missões semanais em dupla, sequência com escudos, níveis, medalhas e torcida. Os dados entram por lançamento manual ou automaticamente pelo app Saúde do iPhone, via Atalhos.

**Foco:** longevidade, com menos gordura abdominal, mais reserva muscular e melhor condicionamento. As regras e a base científica estão em [`docs/CIENCIA.md`](docs/CIENCIA.md).

## O que já tem (v0.1)

- 🔐 **Casais privados por convite**: cada casal é isolado (um não vê nada do outro) e só o administrador gera convites de novos casais
- 🏠 **Hoje**: nível do casal, 🔥 sequência + 🛡️ escudos, 🎯 missão da semana, o dia de cada um, 📣 torcida e sugestão de meta
- ➕ **Lançar**: passos, exercício, sono, força, peso, cintura, VO₂máx e % de gordura
- 📈 **Evolução**: cintura com meta (cintura/altura < 0,5), peso, médias de 7 dias de passos e sono, VO₂máx
- 🏆 **Conquistas**: medalhas e recordes pessoais
- ⚔️ Duelo semanal **opcional** (só aparece se os dois ligarem)
- 📲 API `/api/ingest` com token pessoal para o **Atalho do iPhone** ([guia](docs/ATALHO-IPHONE.md))
- 📱 PWA: no Safari, **Compartilhar → Adicionar à Tela de Início**
- 🔒 Medidas corporais de cada um ficam privadas; o parceiro vê só a atividade

## Segurança e casais

O site é público, mas **nenhum dado aparece sem login**. Cada pessoa tem e-mail e senha próprios, e todo dado pertence a um casal.

| Código | Quem gera | Para quê |
|---|---|---|
| Código mestre (`INVITE_CODE`) | secret no Cloudflare | Só a **primeira conta de todas**. Cria o casal do administrador e para de funcionar depois disso |
| `CSL-XXXX-XXXX` (convite de casal) | administrador, em Ajustes | Cria um **casal novo**. Uso único, vale 30 dias, pode ser revogado |
| `PAR-XXXX-XXXX` (código do par) | qualquer membro, em Ajustes | O par entra no casal. Some quando o casal fica completo (2 pessoas) |

- Senhas com PBKDF2 (100 mil iterações); convites e tokens guardados só como hash
- Sessão em cookie `HttpOnly` + `Secure`, válida por 60 dias
- Depois de 8 tentativas erradas em 15 min (login ou código), o acesso é bloqueado por 15 min
- O administrador vê só o nome dos casais e se o convite foi usado, nunca os dados deles

## Stack

Cloudflare Workers + D1 (SQLite) + assets estáticos. Front em JavaScript puro, sem build.

```
src/worker.js     API, autenticação e gravação
src/game.js       regras do jogo (puras, testadas)
public/           app (HTML/CSS/JS, PWA)
migrations/       esquema do D1
docs/             ciência e guia do Atalho
test/             testes (node --test)
```

## Rodar localmente

```bash
npm install
echo 'INVITE_CODE=um-codigo-secreto' > .dev.vars
npm run dev            # http://localhost:8787 (as tabelas são criadas sozinhas)
npm test
```

## Publicar no Cloudflare

O Worker `projeto-fitness-de-casalzinho` está ligado a este repositório (Workers Builds): cada push na `main` publica em **https://casal-fitness.fabricioguimaraes.com.br**.

1. Banco: crie o D1 `casal-fitness` e coloque o ID em `database_id` no `wrangler.jsonc`. As tabelas o próprio app cria no primeiro acesso.
2. Código mestre: no painel, Worker › Settings › Variables and Secrets › **Secret** `INVITE_CODE`.
3. Acesse o site, toque em **Criar conta** e use o código mestre. Você vira o administrador.

## Roadmap

- [ ] Importar o export.zip do app Saúde (histórico completo)
- [ ] Pilar de proteína/alimentação e água
- [ ] Temporadas de 12 semanas com "chefões" (testes físicos)
- [ ] Integração com o app de treino (cargas/séries)
- [ ] Notificações push (torcida e lembretes)
