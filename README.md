# Echo Box • O Grinch — Como o Echo roubou o Natal (24/12/2026)

Aplicativo PWA *mobile-first* do treino especial de Natal do **Echo Box**, sincronizado em tempo real via **Supabase (Postgres + Edge Function + Realtime Broadcast)** com três interfaces:

- **Atletas (1 celular por trio):** https://isaiasdd.github.io/wod-grinch/
- **Painel TV (16:9 tela cheia):** https://isaiasdd.github.io/wod-grinch/#/tv
- **Painel do Coach:** https://isaiasdd.github.io/wod-grinch/#/admin

> **Modo Ensaio isolado:** alterne para **Ensaio** no `/admin` ou acrescente `?mode=rehearsal` nas URLs para testar com trios fictícios sem afetar o evento real.

---

## Fluxo do treino

1. **Cadastro / Entrada do trio:** cada trio cria seu cadastro (nome, 3 integrantes, cor e ícone) ou entra por código de transferência.
2. **Largada com 10 segundos:** ao tocar em **DAR PLAY NO TREINO**, roda a contagem regressiva de 10 segundos e inicia o **cronômetro geral** do trio.
3. **Atos 1, 2 e 3 já começam liberados:**
   - **Ato 1 • Sozinho na Montanha:** conclusão direta marcando o tempo oficial.
   - **Ato 2 • Roubando o Natal:** card expansível para contagem de Wall Balls (`+1`, `+5`, `+10`, `Desfazer`), **Roubar Atleta (60s)** com bloqueio real no servidor e conclusão marcando o tempo.
   - **Ato 3 • O Coração Cresceu:** conclusão direta marcando o tempo e exibindo o cartão de **🎄 FELIZ NATAL!** (sem spoiler do Ato 4).
4. **Ato 4 • Devolvendo o Natal (segredo protegido no servidor):**
   - No `/admin`, o Coach clica em **😈 LIBERAR ATO 4** (botão único, sem senha).
   - O servidor congela os presentes do Ato 2, calcula `Math.ceil(wallBalls / 10) * 2` Double DB Devil Press, libera a arte secreta do Bode Noel (bucket privado `grinch-private`) e dispara a revelação na TV e nos celulares.

---

## Desenvolvimento local

```bash
npm install
npm run dev
```

## Build e testes

```bash
npm run build
npm test
```
