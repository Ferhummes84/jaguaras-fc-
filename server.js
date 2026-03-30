const express = require('express');
const Database = require('better-sqlite3');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

// DB setup
const db = new Database(process.env.DB_PATH || './jaguaras.db');

db.exec(`
  CREATE TABLE IF NOT EXISTS configs (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS jogadores (
    id TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    posicao TEXT DEFAULT 'Linha',
    tipo_pag TEXT DEFAULT 'porjogo',
    telefone TEXT,
    token TEXT UNIQUE,
    ativo INTEGER DEFAULT 1,
    criado_em TEXT DEFAULT (date('now'))
  );

  CREATE TABLE IF NOT EXISTS jogos (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    aluguel_valor REAL DEFAULT 0,
    aluguel_pago INTEGER DEFAULT 0,
    aluguel_pago_por TEXT,
    criado_em TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS presencas (
    id TEXT PRIMARY KEY,
    jogo_id TEXT,
    jogador_id TEXT,
    convidado_nome TEXT,
    convidado_posicao TEXT,
    confirmado_em TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(jogo_id) REFERENCES jogos(id),
    FOREIGN KEY(jogador_id) REFERENCES jogadores(id)
  );

  CREATE TABLE IF NOT EXISTS pagamentos (
    id TEXT PRIMARY KEY,
    jogador_id TEXT,
    tipo TEXT,
    quantidade_jogos INTEGER DEFAULT 1,
    valor REAL,
    forma_pag TEXT DEFAULT 'dinheiro',
    referencia TEXT,
    descricao TEXT,
    data TEXT DEFAULT (date('now')),
    FOREIGN KEY(jogador_id) REFERENCES jogadores(id)
  );

  CREATE TABLE IF NOT EXISTS movimentacoes (
    id TEXT PRIMARY KEY,
    tipo TEXT,
    valor REAL,
    descricao TEXT,
    categoria TEXT DEFAULT 'geral',
    data TEXT DEFAULT (date('now'))
  );
`);

// Seed default configs
const defaultConfigs = {
  mensalidade: '80',
  valor_jogo: '20',
  aluguel: '100',
  valor_convidado: '25',
  admin_senha: 'jaguaras2023'
};
for (const [k, v] of Object.entries(defaultConfigs)) {
  db.prepare('INSERT OR IGNORE INTO configs (key, value) VALUES (?, ?)').run(k, v);
}

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── HELPERS ────────────────────────────────────────────────
function getConfig(key) {
  const row = db.prepare('SELECT value FROM configs WHERE key = ?').get(key);
  return row ? row.value : null;
}
function getMesRef() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
function calcCaixa() {
  const entradas = db.prepare("SELECT COALESCE(SUM(valor),0) as t FROM movimentacoes WHERE tipo='entrada'").get().t;
  const saidas = db.prepare("SELECT COALESCE(SUM(valor),0) as t FROM movimentacoes WHERE tipo='saida'").get().t;
  const pagamentos = db.prepare("SELECT COALESCE(SUM(valor),0) as t FROM pagamentos").get().t;
  return parseFloat((pagamentos + entradas - saidas).toFixed(2));
}

// ─── AUTH MIDDLEWARE ─────────────────────────────────────────
function adminAuth(req, res, next) {
  const senha = req.headers['x-admin-key'];
  if (senha === getConfig('admin_senha')) return next();
  res.status(401).json({ error: 'Não autorizado' });
}

function playerAuth(req, res, next) {
  const token = req.headers['x-player-token'] || req.query.token;
  const jogador = db.prepare('SELECT * FROM jogadores WHERE token = ? AND ativo = 1').get(token);
  if (!jogador) return res.status(401).json({ error: 'Token inválido' });
  req.jogador = jogador;
  next();
}

// ─── ADMIN AUTH ──────────────────────────────────────────────
app.post('/api/admin/login', (req, res) => {
  const { senha } = req.body;
  if (senha === getConfig('admin_senha')) {
    res.json({ ok: true, token: getConfig('admin_senha') });
  } else {
    res.status(401).json({ error: 'Senha incorreta' });
  }
});

// ─── CONFIGS ─────────────────────────────────────────────────
app.get('/api/admin/configs', adminAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM configs').all();
  const cfg = {};
  rows.forEach(r => cfg[r.key] = r.value);
  delete cfg.admin_senha;
  res.json(cfg);
});

app.put('/api/admin/configs', adminAuth, (req, res) => {
  const allowed = ['mensalidade', 'valor_jogo', 'aluguel', 'valor_convidado', 'admin_senha'];
  for (const [k, v] of Object.entries(req.body)) {
    if (allowed.includes(k)) {
      db.prepare('INSERT OR REPLACE INTO configs (key, value) VALUES (?, ?)').run(k, String(v));
    }
  }
  res.json({ ok: true });
});

// ─── JOGADORES ───────────────────────────────────────────────
app.get('/api/admin/jogadores', adminAuth, (req, res) => {
  const jogadores = db.prepare('SELECT * FROM jogadores WHERE ativo=1 ORDER BY nome').all();
  const mesRef = getMesRef();
  const result = jogadores.map(j => {
    const totalPago = db.prepare("SELECT COALESCE(SUM(valor),0) as t FROM pagamentos WHERE jogador_id=? AND referencia=?").get(j.id, mesRef).t;
    const qtdJogos = db.prepare("SELECT COUNT(*) as c FROM presencas WHERE jogador_id=?").get(j.id).c;
    return { ...j, totalPagoMes: totalPago, qtdJogos };
  });
  res.json(result);
});

app.post('/api/admin/jogadores', adminAuth, (req, res) => {
  const { nome, posicao, tipo_pag, telefone } = req.body;
  if (!nome) return res.status(400).json({ error: 'Nome obrigatório' });
  const id = uuidv4();
  const token = uuidv4().replace(/-/g, '').substring(0, 12).toUpperCase();
  db.prepare('INSERT INTO jogadores (id, nome, posicao, tipo_pag, telefone, token) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, nome.trim(), posicao || 'Linha', tipo_pag || 'porjogo', telefone || '', token);
  res.json({ id, token });
});

app.put('/api/admin/jogadores/:id', adminAuth, (req, res) => {
  const { nome, posicao, tipo_pag, telefone } = req.body;
  db.prepare('UPDATE jogadores SET nome=?, posicao=?, tipo_pag=?, telefone=? WHERE id=?')
    .run(nome, posicao, tipo_pag, telefone || '', req.params.id);
  res.json({ ok: true });
});

app.delete('/api/admin/jogadores/:id', adminAuth, (req, res) => {
  db.prepare('UPDATE jogadores SET ativo=0 WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/admin/jogadores/:id/reset-token', adminAuth, (req, res) => {
  const token = uuidv4().replace(/-/g, '').substring(0, 12).toUpperCase();
  db.prepare('UPDATE jogadores SET token=? WHERE id=?').run(token, req.params.id);
  res.json({ token });
});

// ─── JOGOS ───────────────────────────────────────────────────
app.get('/api/admin/jogos', adminAuth, (req, res) => {
  const jogos = db.prepare('SELECT * FROM jogos ORDER BY data DESC LIMIT 20').all();
  res.json(jogos);
});

app.post('/api/admin/jogos', adminAuth, (req, res) => {
  const { data } = req.body;
  if (!data) return res.status(400).json({ error: 'Data obrigatória' });
  // Check if exists
  const existe = db.prepare('SELECT id FROM jogos WHERE data=?').get(data);
  if (existe) return res.json({ id: existe.id, exists: true });
  const id = uuidv4();
  const aluguel = parseFloat(getConfig('aluguel')) || 0;
  db.prepare('INSERT INTO jogos (id, data, aluguel_valor) VALUES (?, ?, ?)').run(id, data, aluguel);
  res.json({ id });
});

app.get('/api/admin/jogos/proximo', adminAuth, (req, res) => {
  const hoje = new Date().toISOString().split('T')[0];
  const jogo = db.prepare('SELECT * FROM jogos WHERE data >= ? ORDER BY data ASC LIMIT 1').get(hoje);
  res.json(jogo || null);
});

app.put('/api/admin/jogos/:id/aluguel', adminAuth, (req, res) => {
  const { pago, pago_por } = req.body;
  db.prepare('UPDATE jogos SET aluguel_pago=?, aluguel_pago_por=? WHERE id=?').run(pago ? 1 : 0, pago_por || '', req.params.id);
  if (pago) {
    const jogo = db.prepare('SELECT * FROM jogos WHERE id=?').get(req.params.id);
    db.prepare('INSERT INTO movimentacoes (id, tipo, valor, descricao, categoria) VALUES (?, ?, ?, ?, ?)')
      .run(uuidv4(), 'saida', jogo.aluguel_valor, 'Aluguel da Quadra - ' + jogo.data, 'aluguel');
  }
  res.json({ ok: true });
});

// ─── PRESENÇAS ───────────────────────────────────────────────
app.get('/api/admin/jogos/:jogoId/presencas', adminAuth, (req, res) => {
  const presencas = db.prepare(`
    SELECT p.*, j.nome as jogador_nome, j.posicao as jogador_posicao, j.tipo_pag
    FROM presencas p
    LEFT JOIN jogadores j ON j.id = p.jogador_id
    WHERE p.jogo_id = ?
    ORDER BY j.nome
  `).all(req.params.jogoId);
  res.json(presencas);
});

// ─── PAGAMENTOS ──────────────────────────────────────────────
app.get('/api/admin/pagamentos', adminAuth, (req, res) => {
  const { mes } = req.query;
  const ref = mes || getMesRef();
  const pags = db.prepare(`
    SELECT p.*, j.nome as jogador_nome, j.posicao
    FROM pagamentos p
    LEFT JOIN jogadores j ON j.id = p.jogador_id
    WHERE p.referencia = ?
    ORDER BY p.data DESC
  `).all(ref);
  res.json(pags);
});

app.post('/api/admin/pagamentos', adminAuth, (req, res) => {
  const { jogador_id, tipo, quantidade_jogos, valor, forma_pag, referencia, descricao } = req.body;
  if (!jogador_id || !valor) return res.status(400).json({ error: 'Dados incompletos' });
  const id = uuidv4();
  const ref = referencia || getMesRef();
  db.prepare('INSERT INTO pagamentos (id, jogador_id, tipo, quantidade_jogos, valor, forma_pag, referencia, descricao) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, jogador_id, tipo || 'porjogo', quantidade_jogos || 1, parseFloat(valor), forma_pag || 'dinheiro', ref, descricao || '');
  res.json({ id });
});

app.delete('/api/admin/pagamentos/:id', adminAuth, (req, res) => {
  db.prepare('DELETE FROM pagamentos WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ─── MOVIMENTAÇÕES ───────────────────────────────────────────
app.get('/api/admin/movimentacoes', adminAuth, (req, res) => {
  const movs = db.prepare('SELECT * FROM movimentacoes ORDER BY data DESC, rowid DESC LIMIT 50').all();
  res.json(movs);
});

app.post('/api/admin/movimentacoes', adminAuth, (req, res) => {
  const { tipo, valor, descricao, categoria } = req.body;
  const id = uuidv4();
  db.prepare('INSERT INTO movimentacoes (id, tipo, valor, descricao, categoria) VALUES (?, ?, ?, ?, ?)')
    .run(id, tipo, parseFloat(valor), descricao, categoria || 'geral');
  res.json({ id });
});

app.delete('/api/admin/movimentacoes/:id', adminAuth, (req, res) => {
  db.prepare('DELETE FROM movimentacoes WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ─── DASHBOARD ADMIN ─────────────────────────────────────────
app.get('/api/admin/dashboard', adminAuth, (req, res) => {
  const mesRef = getMesRef();
  const totalJogadores = db.prepare('SELECT COUNT(*) as c FROM jogadores WHERE ativo=1').get().c;
  const pagosMes = db.prepare("SELECT COUNT(DISTINCT jogador_id) as c FROM pagamentos WHERE referencia=?").get(mesRef).c;
  const caixa = calcCaixa();
  const hoje = new Date().toISOString().split('T')[0];
  const proximoJogo = db.prepare('SELECT * FROM jogos WHERE data >= ? ORDER BY data ASC LIMIT 1').get(hoje);
  const ultimosPagamentos = db.prepare(`
    SELECT p.*, j.nome as jogador_nome FROM pagamentos p
    LEFT JOIN jogadores j ON j.id = p.jogador_id
    ORDER BY p.data DESC, p.rowid DESC LIMIT 5
  `).all();
  const totalEntradas = db.prepare("SELECT COALESCE(SUM(valor),0) as t FROM movimentacoes WHERE tipo='entrada'").get().t;
  const totalSaidas = db.prepare("SELECT COALESCE(SUM(valor),0) as t FROM movimentacoes WHERE tipo='saida'").get().t;
  const totalPagamentos = db.prepare("SELECT COALESCE(SUM(valor),0) as t FROM pagamentos").get().t;

  res.json({
    totalJogadores, pagosMes,
    pendentes: totalJogadores - pagosMes,
    caixa, proximoJogo, ultimosPagamentos,
    totalEntradas, totalSaidas, totalPagamentos
  });
});

// ─── PLAYER API ──────────────────────────────────────────────
app.get('/api/player/me', playerAuth, (req, res) => {
  const j = req.jogador;
  const mesRef = getMesRef();
  const pagamentos = db.prepare('SELECT * FROM pagamentos WHERE jogador_id=? ORDER BY data DESC').all(j.id);
  const totalMes = db.prepare("SELECT COALESCE(SUM(valor),0) as t FROM pagamentos WHERE jogador_id=? AND referencia=?").get(j.id, mesRef).t;
  const presencas = db.prepare('SELECT p.*, jo.data FROM presencas p JOIN jogos jo ON jo.id=p.jogo_id WHERE p.jogador_id=? ORDER BY jo.data DESC LIMIT 10').all(j.id);

  // Próximo jogo
  const hoje = new Date().toISOString().split('T')[0];
  const proximoJogo = db.prepare('SELECT * FROM jogos WHERE data >= ? ORDER BY data ASC LIMIT 1').get(hoje);
  let minhaPresenca = null;
  if (proximoJogo) {
    minhaPresenca = db.prepare('SELECT * FROM presencas WHERE jogo_id=? AND jogador_id=?').get(proximoJogo.id, j.id);
  }

  res.json({
    jogador: { id: j.id, nome: j.nome, posicao: j.posicao, tipo_pag: j.tipo_pag },
    pagamentos, totalMes, presencas, proximoJogo, minhaPresenca
  });
});

app.get('/api/player/relatorios', playerAuth, (req, res) => {
  // Aluguel dos últimos jogos
  const alugueis = db.prepare('SELECT * FROM jogos ORDER BY data DESC LIMIT 12').all();
  // Compras/equipamentos
  const compras = db.prepare("SELECT * FROM movimentacoes WHERE categoria='equipamento' OR categoria='compra' ORDER BY data DESC").all();
  res.json({ alugueis, compras });
});

app.post('/api/player/presenca', playerAuth, (req, res) => {
  const { jogo_id, convidado_nome, convidado_posicao } = req.body;
  if (!jogo_id) return res.status(400).json({ error: 'jogo_id obrigatório' });

  // Check if already confirmed
  const existe = db.prepare('SELECT id FROM presencas WHERE jogo_id=? AND jogador_id=?').get(jogo_id, req.jogador.id);
  if (existe) {
    // Update convidado
    db.prepare('UPDATE presencas SET convidado_nome=?, convidado_posicao=? WHERE id=?')
      .run(convidado_nome || null, convidado_posicao || null, existe.id);
    // Cobrar convidado se tem nome
    if (convidado_nome) {
      const valorConvidado = parseFloat(getConfig('valor_convidado')) || 25;
      const mesRef = getMesRef();
      // Check if already charged
      const jaCobrouConv = db.prepare("SELECT id FROM pagamentos WHERE jogador_id=? AND descricao LIKE ? AND referencia=?")
        .get(req.jogador.id, `%convidado%${jogo_id}%`, mesRef);
      if (!jaCobrouConv) {
        db.prepare('INSERT INTO pagamentos (id, jogador_id, tipo, valor, forma_pag, referencia, descricao) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(uuidv4(), req.jogador.id, 'convidado', -valorConvidado, 'pendente', mesRef, `Convidado: ${convidado_nome} - jogo ${jogo_id}`);
      }
    }
    return res.json({ ok: true, updated: true });
  }

  const id = uuidv4();
  db.prepare('INSERT INTO presencas (id, jogo_id, jogador_id, convidado_nome, convidado_posicao) VALUES (?, ?, ?, ?, ?)')
    .run(id, jogo_id, req.jogador.id, convidado_nome || null, convidado_posicao || null);

  // Cobrar convidado
  if (convidado_nome) {
    const valorConvidado = parseFloat(getConfig('valor_convidado')) || 25;
    const mesRef = getMesRef();
    db.prepare('INSERT INTO pagamentos (id, jogador_id, tipo, valor, forma_pag, referencia, descricao) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(uuidv4(), req.jogador.id, 'convidado', -valorConvidado, 'pendente', mesRef, `Convidado: ${convidado_nome} - jogo ${jogo_id}`);
  }

  res.json({ ok: true });
});

app.delete('/api/player/presenca/:jogoId', playerAuth, (req, res) => {
  db.prepare('DELETE FROM presencas WHERE jogo_id=? AND jogador_id=?').run(req.params.jogoId, req.jogador.id);
  res.json({ ok: true });
});

// ─── SORTEIO ─────────────────────────────────────────────────
app.get('/api/admin/jogos/:jogoId/sorteio', adminAuth, (req, res) => {
  const presencas = db.prepare(`
    SELECT p.jogador_id as id, j.nome, j.posicao, p.convidado_nome, p.convidado_posicao
    FROM presencas p
    LEFT JOIN jogadores j ON j.id = p.jogador_id
    WHERE p.jogo_id = ?
  `).all(req.params.jogoId);

  // Build full player list including convidados
  const todos = [];
  presencas.forEach(p => {
    todos.push({ id: p.id, nome: p.nome, posicao: p.posicao, tipo: 'jogador' });
    if (p.convidado_nome) {
      todos.push({ id: 'conv_' + p.id, nome: p.convidado_nome, posicao: p.convidado_posicao || 'Linha', tipo: 'convidado' });
    }
  });

  // Shuffle and split
  const goleiros = todos.filter(p => p.posicao === 'Goleiro');
  const linha = todos.filter(p => p.posicao !== 'Goleiro');
  for (let i = goleiros.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [goleiros[i], goleiros[j]] = [goleiros[j], goleiros[i]]; }
  for (let i = linha.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [linha[i], linha[j]] = [linha[j], linha[i]]; }

  const t1 = [], t2 = [];
  if (goleiros[0]) t1.push({ ...goleiros[0], isGK: true });
  if (goleiros[1]) t2.push({ ...goleiros[1], isGK: true });
  for (let i = 2; i < goleiros.length; i++) linha.push(goleiros[i]);
  linha.forEach((p, i) => { if (i % 2 === 0) t1.push(p); else t2.push(p); });

  res.json({ laranja: t1, verde: t2, total: todos.length });
});

// Fallback
app.get('/admin*', (req, res) => res.sendFile(path.join(__dirname, 'public/admin/index.html')));
app.get('/player*', (req, res) => res.sendFile(path.join(__dirname, 'public/player/index.html')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public/index.html')));

app.listen(PORT, () => console.log(`Jaguaras FC rodando na porta ${PORT}`));
