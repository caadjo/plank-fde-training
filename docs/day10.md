# Dia 10 — Contexto e memória

O chat usa o cookie anônimo `workbot_visitor` do Dia 5. O banco cria a tabela `memories` durante a inicialização, com uma chave única por visitante e texto. O modelo menor extrai até três fatos novos depois de uma resposta concluída. Cada visitante pode consultar e apagar suas próprias memórias em `/settings`. Solicitações sem cookie continuam funcionando sem memória.

## Objetivo e arquitetura

O objetivo é manter a continuidade entre conversas e controlar o custo de conversas longas. A janela de contexto é o conjunto de tokens que o modelo consegue processar numa chamada. O navegador guarda a conversa completa em `localStorage`. O servidor seleciona o que enviar ao modelo a cada pedido.

```mermaid
flowchart TD
  A[Chat envia primeiro pedido e histórico recente] --> B[Validar mensagens e ler cookie]
  B --> C{Visitante válido?}
  C -->|Sim| D[Consultar fatos no PostgreSQL]
  C -->|Não| E[Usar nota vazia]
  D --> F[Calcular orçamento]
  E --> F
  F --> G[Preservar primeiro pedido e turnos recentes]
  G --> H{Há mensagens removidas?}
  H -->|Sim| I[Resumir com modelo pequeno]
  H -->|Não| J[Gerar resposta]
  I -->|Sucesso ou falha| J
  J --> K[Transmitir texto e eventos das ferramentas]
  K --> L[Atualizar conversa no navegador]
  K --> M[onEnd agenda extração quando elegível]
  M --> N[after executa após o stream]
  N --> O[Modelo pequeno extrai fatos da troca atual]
  O --> P[Zod valida até três fatos]
  P --> Q[Gravar por visitante no PostgreSQL]
  Q --> D
  R[Visitante abre /settings] --> S[Consultar e agrupar fatos pelo cookie]
  S --> T[Esquecer uma ou confirmar exclusão de todas]
  T --> U[Server Function relê cookie e exclui]
  U --> V[Revalidar /settings]
  V --> S
```

## Identidade e memória de longo prazo

O proxy cria um UUID anônimo com validade de 90 dias. O cookie HttpOnly acompanha as requisições do navegador. O servidor valida o UUID antes de ler ou gravar. O identificador representa um navegador e pode mudar ao limpar os cookies. O chat aceita uma chamada direta sem cookie e pula a memória. O analytics usa a mesma identidade e envia apenas propriedades permitidas.

O PostgreSQL cria a tabela no início da conexão. O PGlite usa o mesmo esquema localmente e em memória nos testes.

```sql
CREATE TABLE IF NOT EXISTS memories (
  visitor text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('preference', 'entity', 'case')),
  text text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (visitor, text)
);
```

A recuperação de memória consulta o visitante por parâmetro SQL e ordena os fatos mais novos primeiro. A página mostra todos. A nota do chat inclui até 8.000 caracteres de fatos JSON, com instruções para tratar os valores como dados. O pedido atual prevalece sobre preferências antigas. A chave única e `ON CONFLICT DO NOTHING` evitam duplicatas exatas em gravações concorrentes. O modelo recebe os fatos conhecidos para evitar paráfrases. Essa deduplicação semântica é aproximada.

```mermaid
flowchart TD
  A[onEnd recebe a mensagem final] --> B{Resposta concluída e visitante válido?}
  B -->|Não| C[Encerrar]
  B -->|Sim| D[after executa após a resposta]
  D --> E{Padrão de credencial detectado?}
  E -->|Sim| C
  E -->|Não| F[Modelo pequeno recebe troca e fatos conhecidos]
  F --> G[Output.object valida até três fatos com Zod]
  G --> H[Filtrar duplicatas e padrões sensíveis]
  H --> I[Inserir lote por visitante]
  F -->|Falha| J[Registrar aviso genérico]
  G -->|Falha| J
  I -->|Falha| J
```

O processamento em segundo plano evita esperar pela extração antes de mostrar a resposta. Uma conversa aberta imediatamente pode começar antes da gravação. O Next.js executa `after` no mesmo processo, dentro dos 60 segundos da rota, sem garantia de repetição. O modelo deve extrair apenas fatos duradouros declarados pelo usuário. A saída estruturada valida formato, categoria, tamanho e quantidade. A veracidade depende do modelo. A verificação de credenciais por padrões pode ignorar uma interação legítima ou deixar passar um segredo desconhecido.

## Orçamento e compactação

O orçamento de tokens é uma política local. O chat usa o primeiro modelo da lista do provedor para tarefas pequenas e, por padrão, para a resposta principal. Os padrões do projeto são Claude Haiku 5.5 e GPT-5.4 mini. O teto de 32.768 tokens limita o custo de entrada mesmo quando o modelo aceita uma janela maior. Ao mudar `CHAT_MODEL`, confira se a janela do modelo escolhido comporta esse teto.

| Reserva               | Critério                                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------- |
| Instruções e memórias | Tamanho efetivo do prompt e da nota                                                       |
| Ferramentas           | Nome, descrição e esquema JSON de cada ferramenta ativa, mais 512 tokens de enquadramento |
| Segurança             | 1.024 tokens para variações na estimativa                                                 |
| Resposta              | 2.048 tokens por etapa de geração                                                         |
| Resumo                | 512 tokens para o texto e a moldura de instruções                                         |
| Etapas de ferramentas | 4.096 tokens de margem para as etapas seguintes                                           |
| Histórico             | Saldo disponível, limitado a 24.000 tokens                                                |

O orçamento do histórico é o menor valor entre 24.000 e o saldo de 32.768 após descontar instruções, memórias, ferramentas e reservas. Com 2.000 tokens de custo fixo, o saldo é 32.768 − 2.000 − 2.048 − 512 − 4.096 − 1.024 = 23.088 tokens.

O cálculo divide o comprimento do JSON por quatro para texto e por três para mensagens com ferramentas, arredondando para cima. Isso inclui textos, argumentos, resultados, metadados e dados estruturados. Uma especificação json-render em uma mensagem também conta. O painel do WorkBot usa uma rota separada e seu conteúdo só entra no orçamento quando aparece no histórico. A estimativa varia com idioma, código, tokenizador e transformação do SDK. O primeiro `onStepEnd` compara a estimativa com `usage.inputTokens` e registra apenas números quando o consumo supera a previsão em mais de 25%. Várias chamadas de ferramentas podem ultrapassar a margem planejada.

A janela deslizante percorre o histórico de trás para frente por turnos completos. A primeira mensagem fica ancorada. Cada ferramenta no formato de UI do SDK reúne chamada e resultado na mesma parte. O algoritmo mantém o maior sufixo contínuo que cabe, em ordem cronológica. Um trecho intermediário grande pode ser resumido. Se o primeiro pedido ou o conjunto obrigatório com o turno atual exceder o orçamento, a rota devolve HTTP 413. O corpo também tem limite de 1 MiB e 120 mensagens.

A sumarização usa apenas o trecho removido e pede objetivo, entidades, decisões, resultados e pendências. O texto final tem até 149 palavras e 1.600 caracteres. O modelo recebe o resumo como dado contextual após `Earlier in this conversation:`. Históricos muito grandes usam lotes de 64 mil caracteres e uma síntese final. O corte pode dividir uma frase ou um JSON. A sumarização adiciona latência antes do streaming e pode perder detalhes. Em caso de erro, o chat segue com o histórico preservado. Dentro do orçamento, o modelo pequeno é dispensado nessa etapa.

O navegador envia até 100 mensagens, reservando a primeira para o objetivo inicial. Acima desse limite, o servidor só consegue resumir o trecho que recebeu. O resumo é recalculado em cada pedido. Um resumo incremental por conversa reduziria o custo de processar repetidamente o mesmo trecho.

## Conceitos e responsabilidades

- **Context window** é a capacidade de uma chamada do modelo. `contextBudget` aplica um teto operacional e reserva espaço para a resposta.
- **Short-term memory** é o contexto da conversa atual. `compact` reúne o pedido inicial, os turnos recentes e um resumo temporário.
- **Long-term memory** persiste entre conversas. `remember` grava fatos por visitante e `listMemories` recupera os dados em cada novo pedido.
- **Sliding window** é a seleção dos turnos recentes que cabem. `fitContext` percorre a conversa de trás para frente e mantém o primeiro pedido como âncora.
- **Context compaction** acrescenta uma síntese ao recorte da janela. `summarize` condensa o trecho descartado e a rota injeta a síntese nas instruções.
- **Memória semântica** guarda fatos como “A pessoa prefere respostas curtas” ou “A pessoa trabalha em Finanças”. A categoria `case` registra um assunto em andamento.
- **Memória episódica** seria um registro de eventos com data e contexto. O histórico local e o resumo temporário fornecem continuidade dentro da conversa. Uma linha do tempo persistente seria uma evolução.
- **Memória procedural** representa métodos de trabalho. O prompt e as ferramentas já definem procedimentos fixos. Aprender procedimentos individuais seria outra evolução.
- **Recuperação** usa o UUID e a recência. A consulta cresce com o número de fatos do visitante. Uma futura paginação em configurações e uma consulta limitada para o chat reduziriam o volume lido.

| Arquivo                                                        | Responsabilidade                                             |
| -------------------------------------------------------------- | ------------------------------------------------------------ |
| `src/proxy.ts`, `src/lib/visitor.ts`, `src/lib/analytics.tsx`  | Emissão, leitura e uso da identidade                         |
| `src/lib/db.ts`, `src/lib/schema.ts`                           | Conexão, inicialização e restrições                          |
| `src/lib/memory.ts`                                            | SQL, nota, extração e filtros                                |
| `src/lib/context.ts`                                           | Limites, estimativa, seleção, resumo e recuperação de falhas |
| `src/app/api/chat/route.ts`, `types.ts`                        | Validação, streaming, uso de tokens e agendamento            |
| `src/lib/chat.ts`, `tools.ts`, `providers.ts`                  | Seleção de modelos, ferramentas e aprovação                  |
| `src/components/chat/`, `src/lib/conversations.ts`             | Histórico e indicadores de execução                          |
| `src/app/api/generate/route.ts`, `src/lib/generated-stream.ts` | Patches JSONL do painel                                      |
| `src/app/settings/page.tsx`, `actions.ts`                      | Consulta dinâmica sob Suspense e exclusão pelo cookie        |
| `src/components/memory-form.tsx`, `site-header.tsx`            | Confirmação, feedback e acesso pelo chat                     |

A exclusão remove os fatos do banco. O histórico local continua acessível e uma nova declaração pode gerar outro fato. Uma extração já em andamento pode terminar depois de uma exclusão. Uma evolução seria versionar as exclusões para invalidar gravações antigas.

## Validação local

Execute os testes reais apenas com autorização de consumo e a chave do provedor escolhido. Os testes de memória usam exemplos sintéticos e a rota usa banco em memória. A suíte comum usa modelos simulados.

```sh
pnpm check
pnpm test:live src/lib/memory.live.test.ts src/app/api/chat/route.live.test.ts
DATABASE_URL=memory:// pnpm dev
```

- Abra `/chat` e envie “My name is Caio. I work in the finance department and I prefer short and direct answers.” Depois que a resposta terminar, abra `/settings` e confira os fatos. Abra uma nova conversa e pergunte “Which department do I work in?”. Exclua o departamento e repita a pergunta em outra conversa.
- Apague uma memória individual e use Esquecer tudo. Cancele primeiro e verifique que os fatos permanecem. Confirme e confira o feedback e o estado vazio. Em uma janela anônima, confirme que os fatos da janela anterior não aparecem.
- Em uma conversa longa, solicite várias leituras de páginas públicas com conteúdo suficiente para ultrapassar o orçamento. Faça uma pergunta relacionada ao primeiro pedido e confira se a resposta mantém o contexto.
- Envie uma mensagem a `/api/chat` sem cookie e confira que recebe a resposta em streaming.

```sh
curl -N http://localhost:3000/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"id":"day10-anonymous","messages":[{"id":"question","role":"user","parts":[{"type":"text","text":"Quanto é 2 + 3?"}]}]}'
```

## Checklist do Day 10

- [x] Identidade anônima compartilhada com analytics, memória isolada por visitante e chat sem cookie.
- [x] Esquema idempotente, SQL parametrizado, deduplicação entre categorias e exclusão individual e coletiva.
- [x] Extração estruturada após o stream, com filtragem de credenciais e tratamento de falhas.
- [x] Orçamento dinâmico, preservação do objetivo, turnos completos, resumo e comparação com o uso real.
- [x] Navegação pelo menu, contador, categorias, confirmação, feedback e estado vazio em `/settings`.
- [x] Testes locais com PGlite e cinco testes reais de memória, resumo, recuperação e calculadora.
- [x] Chromium com três fatos extraídos, recuperação de Finanças, exclusão, nova conversa sem o departamento, isolamento e confirmação de exclusão coletiva.
- [x] Histórico longo com cinco leituras reais da MDN. A estimativa chegou a 27.662 tokens para um orçamento de 24.000. O primeiro pedido e os turnos recentes permaneceram. O resumo independente das duas mensagens descartadas teve 85 palavras. A rota respondeu com o objetivo original do workshop.
- [ ] Validar com PostgreSQL hospedado, Preview e Production após autorização de publicação.

## Publicação no Vercel

Use Node.js 22 compatível com o projeto, pnpm 12.16.1 e o preset Next.js. O usuário do banco deve poder criar a tabela e executar consultas e alterações. Use bancos separados para Preview e Production. Verifique se a duração da função permite os 60 segundos configurados. O endpoint de saúde inicializa o esquema e executa `SELECT 1`. Confirme a persistência em uma nova conversa e a exclusão no mesmo navegador. O MCP deve usar um papel separado com leitura restrita às tabelas necessárias.

Configure `DATABASE_URL` com PostgreSQL, `CHAT_PROVIDER` e a chave do provedor correspondente em Preview e Production. `BRAVE_SEARCH_API_KEY` habilita busca pública. O modelo pequeno vem da lista de modelos do provedor; `CHAT_MODEL` permite configurar o modelo principal.

Abra o PR do Dia 10, aguarde o CI e o Preview. Verifique `/api/health`, os testes manuais acima e as funcionalidades dos Dias 8 e 9 (`/chat` e `/dashboards`). Após o merge e deploy, repita os testes em produção e execute Verify Day 10 na plataforma do curso.
