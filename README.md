# Jaguaras F.C. — Sistema de Gestão

App completo de gestão do time com dois portais: Administrador e Jogadores.

## Estrutura de Arquivos

```
jaguaras/
├── server.js          # Back-end Node.js
├── package.json       # Dependências
├── railway.json       # Config Railway
└── public/
    ├── index.html     # Página inicial (escolha de acesso)
    ├── admin/
    │   └── index.html # Portal do Administrador
    └── player/
        └── index.html # Portal do Jogador
```

## Como Publicar no Railway

### 1. Criar conta
Acesse https://railway.app e crie uma conta gratuita (pode usar o Google).

### 2. Instalar Railway CLI (opcional) ou usar o GitHub

**Via GitHub (mais fácil):**
1. Crie um repositório no GitHub (github.com → New repository → nome: `jaguaras-fc` → Public → Create)
2. Faça upload de TODOS os arquivos desta pasta mantendo a estrutura de pastas
3. No Railway: New Project → Deploy from GitHub repo → selecione `jaguaras-fc`
4. Railway detecta automaticamente o Node.js e faz o deploy

### 3. Após o deploy
- Railway gera um link no formato: `https://jaguaras-fc-xxxx.railway.app`
- Acesse esse link e você verá a tela inicial com os dois botões

## Acessos

| Portal | URL | Senha padrão |
|--------|-----|--------------|
| Administrador | `/admin/` | `jaguaras2023` |
| Jogador | `/player/?token=TOKEN` | Token gerado pelo admin |

> ⚠️ Altere a senha do administrador imediatamente após o primeiro acesso (aba Config).

## Funcionalidades

**Administrador:**
- Cadastro e gestão de jogadores com token único por jogador
- Registro de pagamentos com tipo (1 jogo / 2 jogos / mês) e forma (dinheiro / Pix)
- Controle de caixa (entradas e saídas por categoria)
- Gestão de jogos e aluguel da quadra
- Visualização de presenças confirmadas e sorteio de times
- Compartilhamento do link individual de cada jogador

**Jogador:**
- Acesso via link único (sem senha)
- Confirmação de presença para o próximo jogo
- Opção de levar convidado (nome + posição, valor adicionado à conta)
- Extrato pessoal de pagamentos
- Relatório de aluguéis da quadra e compras de equipamentos
