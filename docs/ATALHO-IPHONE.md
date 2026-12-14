# Atalho do iPhone → Casalzinho Fit

## Jeito fácil: Atalho pronto

O arquivo `atalho/casalzinho-fit-sem-assinatura.shortcut` já vem montado. Ele lê do app Saúde os passos, os minutos de exercício e as calorias ativas do dia, mais o sono da última noite, e envia tudo para o app. Treino de força, cardio e alimentação vocês marcam na aba **Lançar**.

1. **Assine o arquivo no Mac** (o iPhone só importa atalhos assinados). No Terminal, dentro da pasta do arquivo:
   ```bash
   shortcuts sign --mode anyone --input casalzinho-fit-sem-assinatura.shortcut --output "Casalzinho Fit.shortcut"
   ```
2. **Mande o "Casalzinho Fit.shortcut" para o iPhone** por AirDrop (ou iCloud Drive) e toque nele. Mande também para a Rafaela.
3. **Cole o token quando o iPhone pedir.** Ele fica no app, em **Ajustes → Atalho do iPhone → Gerar token**.
4. **Rode uma vez na mão** e toque em **Permitir** nos acessos ao Saúde. Deve aparecer a notificação "Dados do Saúde enviados".
5. **Automatize:** app Atalhos → **Automação** → **+** → **Hora do Dia** → 22:00, Diariamente → **Executar Imediatamente** → escolha "Casalzinho Fit".

Para gerar o arquivo de novo (outro endereço, por exemplo): `python3 tools/gerar_atalho.py https://seu-endereco/api/ingest`.

## Montar à mão (alternativa)

Um app web não lê o app Saúde direto, mas o app **Atalhos** lê. O Atalho junta os números do dia e envia para a API. Cada um de vocês monta o seu, no próprio iPhone, com o próprio token.

> Os nomes das ações podem variar um pouco conforme a versão do iOS. Rodar o atalho mais de uma vez no mesmo dia não duplica nada, porque os valores daquele dia são atualizados.

## 1. Gere seu token

No app: **Ajustes → Atalho do iPhone → Gerar token**. Copie o token (ele só aparece uma vez).

## 2. Crie o atalho "Enviar Saúde"

No app Atalhos, toque em **+** e adicione as ações nesta ordem:

1. **Encontrar Amostras de Saúde**, com Tipo = *Passos* e Data de Início = *hoje*.
   Depois **Calcular Estatísticas** → *Soma*. Renomeie a variável para `Passos`.
2. **Encontrar Amostras de Saúde**, com Tipo = *Minutos de Exercício* e Data de Início = *hoje*.
   Depois **Calcular Estatísticas** → *Soma*. Renomeie para `Exercicio`.
3. **Encontrar Amostras de Saúde**, com Tipo = *Energia Ativa* e Data de Início = *hoje*.
   Depois **Calcular Estatísticas** → *Soma*. Renomeie para `Kcal`.
4. **Encontrar Amostras de Saúde**, com Tipo = *Análise do Sono*, Data de Início = *nas últimas 1 dias* e Valor ≠ *Na Cama* e ≠ *Acordado*.
   Depois **Obter Detalhes das Amostras de Saúde** → *Duração*, e **Calcular Estatísticas** → *Soma*.
   Deixe a duração em **minutos** e renomeie para `SonoMin`.
5. **Encontrar Treinos**, com Tipo = *Treino de Força Tradicional* (adicione também *Treino de Força Funcional*, se usarem) e Data de Início = *hoje*.
   Depois **Obter Detalhes dos Treinos** → *Duração* em minutos, e **Calcular Estatísticas** → *Soma*. Renomeie para `ForcaMin`.
6. **Encontrar Treinos**, com Data de Início = *hoje* e Tipo = *Caminhada*, *Corrida*, *Ciclismo*, *Elíptico*, *HIIT*, *Natação*, *Dança* ou *Remo* (os treinos de cardio que vocês usam).
   Depois **Obter Detalhes dos Treinos** → *Duração* em minutos, e **Calcular Estatísticas** → *Soma*. Renomeie para `CardioMin`.
7. **Data Atual**, depois **Formatar Data** com formato personalizado `yyyy-MM-dd`. Renomeie para `Dia`.
8. **Dicionário** com as chaves:

   | Chave | Tipo | Valor |
   |---|---|---|
   | `date` | Texto | `Dia` |
   | `steps` | Número | `Passos` |
   | `exercise_min` | Número | `Exercicio` |
   | `active_kcal` | Número | `Kcal` |
   | `sleep_min` | Número | `SonoMin` |
   | `strength_min` | Número | `ForcaMin` |
   | `cardio_min` | Número | `CardioMin` |

9. **Obter Conteúdo do URL**:
   - URL: `https://casal-fitness.fabricioguimaraes.com.br/api/ingest`
   - Método: **POST**
   - Cabeçalhos: `Authorization` = `Bearer SEU_TOKEN`
   - Corpo da Requisição: **Arquivo** → `Dicionário`. Também funciona com corpo **JSON**, mapeando cada campo.
10. (Opcional) **Mostrar Notificação** com o resultado.

Se o atalho mandar `strength_min` de 10 ou mais, o dia conta como treino de força. Com `cardio_min` de 20 ou mais, conta como dia de cardio.

Alimentação (`diet_ok`, `protein_ok`) é marcada à mão na aba **Lançar**.

## 3. Automatize

Em Atalhos → **Automação → +** → **Hora do Dia** → 22:00, Diariamente → **Executar Imediatamente** → escolha "Enviar Saúde".

Dica: crie uma segunda automação às 08:00 que envia o dia anterior (troque "hoje" por "ontem" e ajuste `Dia` para ontem). Assim os passos da noite também entram.

## Peso e cintura

Se usarem balança inteligente que grava no Saúde, adicionem ao dicionário:
`weight_kg` (última amostra de *Peso*), `body_fat_pct` e `vo2max` (*VO₂ máx.* do Watch, que aparece de tempos em tempos).
A cintura se lança pelo app (aba **Lançar**), uma vez por semana, com a fita na altura do umbigo.

## Importar histórico (backfill)

A API aceita até 400 dias numa chamada:

```json
{ "days": [ { "date": "2026-12-01", "steps": 8123, "exercise_min": 34, "sleep_h": 7.2 }, … ] }
```

Uma ferramenta de importação do arquivo **Exportar Todos os Dados de Saúde** (export.zip) está no roadmap.

## Formato aceito

- Datas: `2026-12-13` ou `13/12/2026` (sem data = hoje, fuso de São Paulo)
- Números: `7.5`, `7,5`, `8.123` (milhar) ou `"8123 passos"`
- Campos: `steps`, `exercise_min`, `cardio_min`, `diet_ok`, `protein_ok`, `active_kcal`, `sleep_h` **ou** `sleep_min`, `strength` (true/false) **ou** `strength_min`, `weight_kg`, `waist_cm`, `body_fat_pct`, `vo2max`
