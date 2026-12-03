# Longtail Scout

AI agent that researches Solana long-tail tokens with live CoinGecko data,
built for the CoinGecko API × Superteam **Long Tail** hackathon (AI Agents track).

## What it does
- Pulls the Solana-ecosystem market board + trending list from the CoinGecko API
- Scores every token 0–100 on momentum (24h/7d), liquidity depth (volume/mcap),
  size, and volatility risk, then writes a plain-language agent brief per token
- Reads live Solana state over RPC: current slot and any wallet's SOL balance
  and token holdings, so research sits next to on-chain reality
- Auto-refreshes every minute; responses cached 60s to respect API limits

## CoinGecko API role
Core data source: `/coins/markets?category=solana-ecosystem` and
`/search/trending`. Set `COINGECKO_API_KEY` to use a demo/Analyst key
(`x-cg-demo-api-key` header); without it the public endpoints are used.

## Solana integration
Live JSON-RPC reads (`getSlot`, `getBalance`, `getTokenAccountsByOwner`)
against mainnet-beta (override with `SOLANA_RPC`).

## Run
```sh
node server.mjs        # http://localhost:3000, no dependencies
```
