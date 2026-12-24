# Echo Box • O Grinch — Como o Echo roubou o Natal

## Pedido ao Antigravity

Desenvolva o aplicativo do treino especial de Natal do Echo Box para 24/12/2026. Antes de implementar, examine os dois aplicativos de contagem anteriores disponíveis no projeto. Reutilize a arquitetura, os componentes, a navegação, a identidade visual, a autenticação e a sincronização que já funcionam. Caso não encontre os projetos, informe a limitação e siga as convenções disponíveis no repositório.

Implemente e teste o fluxo completo nas três interfaces. A grande surpresa é transformar o ranking de presentes roubados em metas de Double DB Devil Press. O segredo deve ser preservado até o coach fazer a revelação.

## 1. Escopo e cronograma

| Relógio externo | Etapa | Ação do trio |
|---|---|---|
| 00:00–07:00 | Ato 1 • Sozinho na Montanha | Concluir |
| 07:00–09:00 | Transição | Aguardar |
| 09:00–21:00 | Ato 2 • Roubando o Natal | Contar Wall Balls e roubar um atleta |
| 21:00–23:00 | Transição | Aguardar |
| 23:00–32:00 | Ato 3 • O Coração Cresceu | Concluir |
| 32:00–34:00 | Transição | Aguardar a revelação e conferir a meta |
| 34:00–40:00 | Ato 4 • Devolvendo o Natal | Contar Double DB Devil Press e concluir |

O cronograma orienta o coach. O relógio geral, os slides e os vídeos ficam fora do app. Não criar cronômetro geral, player de vídeo ou avanço automático de atos. A única contagem de tempo visível no treino é a dos 60 segundos de roubo. Somente os atos 2 e 4 têm contadores de repetições.

## 2. Experiência e identidade visual

- **Atletas** usam um celular principal por trio, com layout mobile-first, números grandes, botões fáceis de tocar durante o treino e confirmação visual imediata.
- **TV** exibe um painel 16:9 em tela cheia, legível à distância, com atualizações em tempo real. Manter nomes e resultados visíveis mesmo com muitos trios, usando páginas automáticas se necessário.
- **Admin** é a área exclusiva do coach, protegida por autenticação e autorização no servidor.
- Preservar o padrão Echo. Usar verde escuro, vermelho natalino, preto, creme e amarelo Echo #FFD130. Usar o logo oficial e o Bode Noel quando disponíveis. Manter bom contraste, com texto e ícones além das cores.
- Cadastrar nome do trio, três integrantes e identificação visual. Vincular o dispositivo ao trio e recuperar a sessão após recarregar a página. Permitir que o coach transfira o controle para outro celular sem perder a contagem.

## 3. Controle dos atos

O coach abre e encerra cada etapa para todos. Concluir no celular encerra apenas a participação daquele trio na etapa. O trio aguarda a próxima liberação. O coach pode encerrar no limite de tempo mesmo com trios pendentes. Registrar separadamente quem concluiu e quem atingiu o limite. Bloquear lançamentos após a conclusão ou encerramento, salvo correção administrativa.

Nunca exibir nomes de etapas futuras, número total de atos, textos como “Ato 1 de 4” ou qualquer dica sobre a conversão antes da revelação. Isso vale também para a TV, notificações, dados enviados ao navegador e restauração da sessão.

### Ato 1 • Sozinho na Montanha

No celular, mostrar somente o nome do trio, o nome do ato e **CONCLUIR ATO 1**. Após o toque, mostrar uma tela de espera. Na TV, listar os trios e seus status. Sem contagem de movimentos.

### Ato 2 • Roubando o Natal

Cada Wall Ball registrado equivale a um presente roubado. O total pertence ao trio. Não contar Snatches, Farmer Carry nem rodízios.

No celular, exibir nome, posição atual, total de presentes e controles **+1**, **+5**, **+10**, **Desfazer última ação**, **ROUBAR ATLETA** e **CONCLUIR ATO 2**. Animar brevemente um presente a cada incremento. O contador de Wall Balls e o total de presentes representam o mesmo valor.

#### Roubo de atleta

1. Permitir um único roubo bem-sucedido por trio durante o Ato 2. Listar apenas os adversários elegíveis. Confirmar o alvo antes de gastar o roubo.
2. O servidor valida a operação e inicia 60 segundos. Exibir o tempo restante e os nomes envolvidos nos dois celulares e um alerta na TV.
3. O atleta roubado ajuda o trio que realizou o roubo. Esse trio registra no próprio celular os Wall Balls efetivamente feitos pelos dois atletas. Não duplicar pontos automaticamente e não transferir presentes antigos.
4. O trio desfalcado mantém os Snatches e o Farmer Carry. Suspender os registros de Wall Balls durante o roubo, inclusive no servidor.
5. Impedir autorroubo, alvos que já concluíram e dois roubos simultâneos contra o mesmo alvo. Se dois trios disputarem o mesmo alvo, aceitar somente a primeira operação válida e preservar o direito de roubo do outro.
6. Ao final dos 60 segundos, restaurar automaticamente a contagem do alvo se ainda estiver ativo. Encerrar o roubo também se o coach cancelar ou encerrar o ato. Reconectar ou atualizar a tela não reinicia o prazo.

#### Ranking da TV

Exibir **RANKING DE PRESENTES ROUBADOS** em ordem decrescente, com posição, nome, presentes de cada trio e soma do box. Destacar o pódio, animar mudanças de posição e informar roubos ativos. Usar o mesmo critério de classificação na TV e no celular. Em empate, manter a mesma colocação e ordenar os nomes alfabeticamente.

Ao encerrar o ato, congelar o total de cada trio, inclusive dos que não tocaram em concluir. Usar esse retrato para o ranking final e a conversão. Antes da revelação, permitir correção explícita pelo coach com registro da alteração e recálculo da prévia.

#### Mensagens opcionais no celular

Alternar ocasionalmente sem bloquear os botões ou antecipar a surpresa.

- 🎁 Quanto mais presentes, melhor!
- 😈 Não tenha piedade!
- 🏆 O primeiro colocado terá uma recompensa especial!
- 💚 O Grinch está orgulhoso de vocês!
- 🎅 Cada repetição será recompensada!
- 📈 Todo esforço será devidamente reconhecido!

### Ato 3 • O Coração Cresceu

No celular, mostrar somente nome do trio, nome do ato e **CONCLUIR ATO 3**. Na TV, mostrar os status de conclusão. Sem contador de movimentos.

Após a conclusão, exibir uma tela que pareça o encerramento definitivo. Ao fim do ato, mostrar a mesma mensagem a todos até o coach revelar a surpresa. Não usar indicador de espera, botão de próxima etapa ou animação de carregamento.

> 🎄 FELIZ NATAL!
>
> Obrigado por participar do nosso treino especial.
>
> Família Echo Box 💛

### Ato 4 • Devolvendo o Natal

#### Momento 1 — Revelação manual

O coach aciona **😈 REVELAR ATO SECRETO** e confirma. Só então liberar os dados do Ato 4 para celulares e TV. Exibir imediatamente a meta individual de cada trio no celular, com a mensagem de revelação. Os botões de contagem ficam bloqueados até o sinal de início.

> O Grinch se arrependeu...
>
> E agora vocês também vão se arrepender.
>
> DEVOLVAM OS PRESENTES!

Na TV, reapresentar o ranking final de presentes, escurecer a tela, mostrar a mensagem e transformar os números em metas de Devil Press. Exibir **HORA DE DEVOLVER OS PRESENTES** com o nome de cada trio, presentes e meta lado a lado. Manter a sequência curta e permitir ao coach pular a animação. A apresentação externa tem uma janela de aproximadamente 15 segundos para mostrar esse placar.

#### Cálculo exclusivo do servidor

A cada grupo de 10 Wall Balls, mesmo incompleto, o trio deve fazer 2 Double DB Devil Press. Arredondar a quantidade de grupos para cima antes de multiplicar. Não aplicar teto por padrão. A meta é compartilhada pelo trio.

```typescript
const devilPress = Math.ceil(wallBalls / 10) * 2;
```

Permitir ao coach configurar o tamanho do grupo e as repetições por grupo antes da revelação. Ambos devem ser inteiros positivos. Gravar a regra aplicada e a meta no momento da revelação. Repetir o comando não pode duplicar a meta nem reiniciar o progresso.

| Wall Balls | Devil Press |
|---:|---:|
| 0 | 0 |
| 1 | 2 |
| 10 | 2 |
| 11 | 4 |
| 100 | 20 |
| 123 | 26 |
| 150 | 30 |
| 187 | 38 |
| 200 | 40 |
| 247 | 50 |
| 300 | 60 |

#### Momento 2 — Início manual

O coach aciona **INICIAR ATO 4** separadamente. No celular, exibir presentes roubados, meta total, movimento **Double DB Devil Press**, número grande de repetições restantes e barra de progresso.

- Começar com o número restante igual à meta. Disponibilizar **−1**, **−2**, **−5** e **Desfazer última ação**.
- Impedir valores negativos e progresso acima da meta. Limitar o desconto ao saldo disponível. Se faltarem 3 e o atleta tocar em −5, chegar a zero. Desfazer restaura exatamente 3.
- Habilitar **CONCLUIR ATO 4** somente quando o saldo for zero. Se a meta inicial for zero, permitir concluir assim que o coach iniciar o ato.
- Ao confirmar, registrar a ordem de chegada pelo servidor, mostrar confetes e a mensagem abaixo.

> MISSÃO CUMPRIDA!
>
> Você salvou o Natal! 🎄

Na TV, exibir barras de progresso, repetições restantes e ordem de conclusão. Ao encerrar o treino, preservar o saldo de quem atingiu o limite de tempo e os resultados de quem concluiu.

## 4. Painel do coach

- Criar, editar e excluir trios com confirmação para exclusões. Gerenciar vínculos dos celulares.
- Visualizar o ato atual e os trios ativos, concluídos e pendentes.
- Liberar e encerrar atos globalmente. Corrigir contagens e reabrir um trio em caso de conclusão acidental.
- Monitorar e cancelar roubos. Configurar a conversão e ver a prévia secreta das metas.
- Manter **REVELAR ATO SECRETO** separado de **INICIAR ATO 4**. Exigir confirmação para a revelação.
- Reiniciar o evento somente com confirmação explícita. Disponibilizar modo de ensaio com trios fictícios e dados isolados do evento real.

## 5. Consistência e validação

Use o servidor como fonte de verdade para a etapa atual, permissões, horário dos roubos, totais e classificação. Cada trio altera apenas seus próprios dados pelas ações autorizadas. A TV é somente leitura. Antes da revelação, mantenha a fórmula, as metas e o roteiro secreto fora das respostas públicas, dos canais de atualização e do código entregue às interfaces públicas.

Identifique cada operação para que um reenvio não conte duas vezes. Preserve toques rápidos intencionais. Desfazer deve reverter a última alteração válida do próprio trio uma única vez. Em perda de conexão, avisar o usuário, distinguir ações pendentes de confirmadas e reconciliar com o servidor ao reconectar. Não aceitar lançamentos de uma etapa já encerrada. Manter histórico das correções administrativas.

## 6. Testes antes da entrega

- Simular o fluxo completo com pelo menos três trios, TV e admin. Conferir que os atos 1 e 3 têm somente conclusão e que um trio não avança os demais.
- Validar botões, desfazer, duas solicitações de roubo simultâneas contra o mesmo alvo, bloqueio da contagem, expiração, cancelamento e encerramento antecipado.
- Atualizar celulares e TV durante um roubo e durante o falso encerramento. Conferir que os prazos e o segredo são preservados.
- Testar todos os valores da tabela, a revelação sem início da contagem, o saldo zero e o fim do tempo com saldo pendente.
- Testar desconexão, reenvio, permissões de outro trio e tentativa de acesso antecipado aos dados secretos.
- Entregar o aplicativo funcionando, instruções para abrir cada interface, configuração necessária, roteiro curto de operação do coach e resumo dos testes realizados. Indicar o que ficou sem validação.
