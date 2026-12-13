# 💞 Casalzinho Fit

Plataforma gamificada de saúde e condicionamento para o casal: missões semanais em dupla, sequência com escudos, níveis, medalhas e torcida. Os dados entram por lançamento manual ou automaticamente pelo app Saúde do iPhone, via Atalhos.

**Foco:** longevidade, com menos gordura abdominal, mais reserva muscular e melhor condicionamento. As regras e a base científica estão em [`docs/CIENCIA.md`](docs/CIENCIA.md).

## O que já tem (v0.1)

- 🔐 Login só por convite (máx. 2 contas, o casal)
- 🏠 **Hoje**: nível do casal, 🔥 sequência + 🛡️ escudos, 🎯 missão da semana, o dia de cada um, 📣 torcida e sugestão de meta
- ➕ **Lançar**: passos, exercício, sono, força, peso, cintura, VO₂máx e % de gordura
- 📈 **Evolução**: cintura com meta (cintura/altura < 0,5), peso, médias de 7 dias de passos e sono, VO₂máx
- 🏆 **Conquistas**: medalhas e recordes pessoais
- ⚔️ Duelo semanal **opcional** (só aparece se os dois ligarem)
- 📲 API `/api/ingest` com token pessoal para o **Atalho do iPhone** ([guia](docs/ATALHO-IPHONE.md))
- 📱 PWA: no Safari, **Compartilhar → Adicionar à Tela de Início**
- 🔒 Medidas corporais de cada um ficam privadas; o parceiro vê só a atividade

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
npm run db:migrate:local
npm run dev            # http://localhost:8787
npm test
```

## Publicar no Cloudflare

```bash
npx wrangler login
npx wrangler d1 create casalzinho-fit      # copie o database_id para o wrangler.jsonc
npx wrangler secret put INVITE_CODE        # código que vocês dois vão usar no cadastro
npm run deploy                             # aplica as migrations e publica
```

Para usar o domínio próprio, descomente `routes` no `wrangler.jsonc` (`fit.fabricioguimaraes.com.br`).

## Roadmap

- [ ] Importar o export.zip do app Saúde (histórico completo)
- [ ] Pilar de proteína/alimentação e água
- [ ] Temporadas de 12 semanas com "chefões" (testes físicos)
- [ ] Integração com o app de treino (cargas/séries)
- [ ] Notificações push (torcida e lembretes)
