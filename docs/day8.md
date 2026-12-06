# Dia 8 — Chat web

O chat em `/chat` usa o mesmo endpoint que o assistente em `/admin/assistant`. O histórico fica no navegador, com uma conversa separada para o console. O comando `/research` do Dia 7 continua disponível no terminal.

## Executar localmente

Configure em `.env.local` a chave do provedor selecionado em `CHAT_PROVIDER`. O padrão é `anthropic`. Use `CHAT_MODEL` para substituir o modelo pequeno do provedor. `BRAVE_SEARCH_API_KEY` habilita a busca na web. Notas confirmadas pelo usuário são persistidas com a configuração existente de `DATABASE_URL`.

Abra `/chat` pelo menu após iniciar o projeto com `pnpm dev`. Pergunte “Quanto é 1234 × 5678?” e confira o painel da calculadora e o resultado 7.006.652.

A rota recebe um objeto com `id` e `messages`. Cada mensagem contém `id`, `role` e `parts`. Para conferir o protocolo de streaming diretamente:

```sh
curl -N http://localhost:3000/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"id":"day8-smoke","messages":[{"id":"question-1","role":"user","parts":[{"type":"text","text":"Use a calculadora para multiplicar 1234 por 5678."}]}]}'
```

O fluxo inclui eventos de entrada da ferramenta, saída e texto. `pnpm test:live` exercita os dois provedores com as chaves locais.

## Preview e produção no Vercel

- Configure `ANTHROPIC_API_KEY` ou `OPENAI_API_KEY` e `CHAT_PROVIDER` no ambiente correspondente. Configure `DATABASE_URL` tanto em Preview quanto em Production. Adicione `BRAVE_SEARCH_API_KEY` se quiser disponibilizar busca pública.
- O endpoint usa o runtime Node.js e declara `maxDuration = 60`. O chat e o console usam as credenciais do projeto, então aplique a proteção de acesso do ambiente antes de compartilhar o link.
- No Preview do PR e novamente em produção após o merge, verifique `/api/health`, faça a pergunta de cálculo em `/chat` e confira o resultado da ferramenta no painel. Recarregue a página para verificar o histórico. Abra `/admin/assistant` e verifique que o console tem sua própria conversa.
