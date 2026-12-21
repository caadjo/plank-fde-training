# Dia 10 — Contexto e memória

O chat usa o cookie anônimo `workbot_visitor` do Dia 5. O banco cria a tabela `memories` durante a inicialização, com uma chave única por visitante e texto. O modelo menor extrai até três fatos novos depois de uma resposta concluída. Cada visitante pode consultar e apagar suas próprias memórias em `/settings`. Solicitações sem cookie continuam funcionando sem memória.

O orçamento estimado do histórico é de 24.000 tokens. O primeiro pedido e os turnos recentes completos ficam no contexto. O trecho removido é resumido pelo modelo menor, em menos de 150 palavras. O sistema reserva espaço para as instruções, os fatos lembrados, ferramentas e a resposta.

## Validação local

```sh
pnpm check
pnpm test:live src/lib/memory.live.test.ts
pnpm test:live src/app/api/chat/route.live.test.ts -t "stores a real reply's memory"
pnpm dev
```

- Abra `/chat` e diga que trabalha em Finanças e prefere respostas curtas. Depois que a resposta terminar, abra `/settings` e confira os fatos. Abra uma nova conversa e peça uma explicação de um procedimento.
- Apague uma memória individual e use Esquecer tudo. A página deve refletir as mudanças. Em uma janela anônima, confirme que os fatos da janela anterior não aparecem.
- Em uma conversa longa, solicite várias leituras de páginas públicas com conteúdo suficiente para ultrapassar o orçamento. Faça uma pergunta relacionada ao primeiro pedido e confira se a resposta mantém o contexto.
- Envie uma mensagem a `/api/chat` sem cookie e confira que recebe a resposta em streaming.

```sh
curl -N http://localhost:3000/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"id":"day10-anonymous","messages":[{"id":"question","role":"user","parts":[{"type":"text","text":"Quanto é 2 + 3?"}]}]}'
```

## Publicação no Vercel

Configure `DATABASE_URL` com PostgreSQL, `CHAT_PROVIDER` e a chave do provedor correspondente em Preview e Production. `BRAVE_SEARCH_API_KEY` habilita busca pública. O modelo pequeno vem da lista de modelos do provedor; `CHAT_MODEL` permite configurar o modelo principal.

Abra o PR do Dia 10, aguarde o CI e o Preview. Verifique `/api/health`, os testes manuais acima e as funcionalidades dos Dias 8 e 9 (`/chat` e `/dashboards`). Após o merge e deploy, repita os testes em produção e execute Verify Day 10 na plataforma do curso.
