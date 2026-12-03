// Longtail Scout — AI agent that researches Solana long-tail tokens with
// CoinGecko market data and live Solana RPC reads. No dependencies.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const CG = 'https://api.coingecko.com/api/v3';
const KEY = process.env.COINGECKO_API_KEY || '';
const RPC = process.env.SOLANA_RPC || 'https://api.mainnet-beta.solana.com';
const cache = new Map();

async function cg(path) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.t < 60_000) return hit.v;
  const headers = KEY ? { 'x-cg-demo-api-key': KEY } : {};
  const r = await fetch(CG + path, { headers });
  if (!r.ok) throw new Error(`CoinGecko ${r.status}`);
  const v = await r.json();
  cache.set(path, { t: Date.now(), v });
  return v;
}

async function rpc(method, params) {
  const r = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
}

// Agent scoring: momentum, liquidity depth, size, volatility risk.
function score(c) {
  const ch24 = c.price_change_percentage_24h ?? 0;
  const ch7 = c.price_change_percentage_7d_in_currency ?? 0;
  const volRatio = c.market_cap ? (c.total_volume / c.market_cap) : 0;
  const momentum = Math.max(-30, Math.min(30, ch24 * 1.2 + ch7 * 0.3));
  const liquidity = Math.min(30, volRatio * 120);
  const size = c.market_cap_rank ? Math.max(0, 20 - c.market_cap_rank / 25) : 0;
  const risk = Math.min(20, Math.abs(ch24) * 0.8);
  const total = Math.max(0, Math.min(100, Math.round(50 + momentum + liquidity + size - risk)));
  const verdict = total >= 75 ? 'STRONG WATCH' : total >= 60 ? 'WATCH' : total >= 45 ? 'NEUTRAL' : 'AVOID';
  return { total, verdict, momentum: +momentum.toFixed(1), liquidity: +liquidity.toFixed(1), size: +size.toFixed(1), risk: +risk.toFixed(1) };
}

function brief(c, s) {
  const dir = (c.price_change_percentage_24h ?? 0) >= 0 ? 'up' : 'down';
  return `${c.name} (${c.symbol.toUpperCase()}) is ${dir} ${Math.abs(c.price_change_percentage_24h ?? 0).toFixed(1)}% in 24h ` +
    `at $${c.current_price}, rank #${c.market_cap_rank ?? '—'}, volume/mcap ${((c.total_volume / (c.market_cap || 1)) * 100).toFixed(1)}%. ` +
    `Agent score ${s.total}/100 → ${s.verdict}. Momentum ${s.momentum}, liquidity ${s.liquidity}, risk penalty ${s.risk}.`;
}

async function scout() {
  const [markets, trending] = await Promise.all([
    cg('/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=30&page=1&price_change_percentage=24h,7d'),
    cg('/search/trending'),
  ]);
  const trendIds = new Set(trending.coins.map(x => x.item.id));
  const picks = markets.filter(c => !/usd|dai|eur/.test(c.symbol)).map(c => {
    const s = score(c);
    return {
      id: c.id, name: c.name, symbol: c.symbol, image: c.image,
      price: c.current_price, rank: c.market_cap_rank,
      change24h: c.price_change_percentage_24h,
      change7d: c.price_change_percentage_7d_in_currency,
      volume: c.total_volume, mcap: c.market_cap,
      trending: trendIds.has(c.id), score: s, brief: brief(c, s),
    };
  }).sort((a, b) => b.score.total - a.score.total);
  const slot = await rpc('getSlot', []);
  return { generatedAt: new Date().toISOString(), solanaSlot: slot, picks };
}

async function wallet(address) {
  const [bal, tokens] = await Promise.all([
    rpc('getBalance', [address]),
    rpc('getTokenAccountsByOwner', [address, { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' }, { encoding: 'jsonParsed' }]),
  ]);
  const held = tokens.value
    .map(t => ({ mint: t.account.data.parsed.info.mint, amount: t.account.data.parsed.info.tokenAmount.uiAmount }))
    .filter(t => t.amount > 0);
  return { address, sol: bal.value / 1e9, tokenAccounts: held.length, tokens: held.slice(0, 20) };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const json = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  try {
    if (url.pathname === '/api/scout') return json(200, await scout());
    if (url.pathname === '/api/wallet') {
      const a = url.searchParams.get('address') || '';
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return json(400, { error: 'invalid Solana address' });
      return json(200, await wallet(a));
    }
    const html = await readFile(new URL('./public/index.html', import.meta.url));
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(html);
  } catch (e) {
    json(502, { error: String(e.message || e) });
  }
});

server.listen(process.env.PORT || 3000, () => console.log('Longtail Scout on :' + (process.env.PORT || 3000)));
