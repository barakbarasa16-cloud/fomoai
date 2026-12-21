# FOMOAI

AI-inspired memecoin market scanner and membership website.

## Features
- Live DEX Screener market data
- FOMO, momentum and liquidity-risk indicators
- Normal and VIP membership pages
- User registration/login
- Separate admin panel
- Stripe and PayPal integration scaffolding

> Scanner signals are indicators only and are not financial advice.


## Birdeye Data integration

FOMOAI can use Birdeye as its server-side market-data provider. The API key must remain on the server and must never be placed in browser JavaScript.

### Configure

Add `BIRDEYE_API_KEY` to the Vercel project environment variables for Preview and Production, then redeploy. For local development, add it to `.env`.

### Endpoints

- `GET /api/birdeye/status` — reports whether the key is configured and the supported chain sets.
- `GET /api/birdeye/meme-list?chain=solana&sort_by=volume_24h_usd&limit=100` — meme discovery. Birdeye's meme-list endpoint currently supports Solana, BNB Chain, Monad and Robinhood.
- `GET /api/birdeye/ohlcv?chain=solana&address=<token-address>&type=1m&count=240` — OHLCV V3 candles for supported networks.
- `GET /api/birdeye/price?chain=solana&address=<token-address>` — latest spot price for live chart updates.

All endpoints require the existing FOMOAI bearer-token authentication. The browser calls FOMOAI's API; the server forwards the request using `X-API-KEY` and `x-chain`.

### Data behavior

The scanner keeps its existing cross-chain discovery source as a fallback and supplements it with Birdeye meme discovery. Charts prefer Birdeye OHLCV V3 and fall back to the existing candle provider if Birdeye is unavailable. The selected token's latest price is refreshed every 10 seconds when Birdeye is configured.

Birdeye's meme-list chain coverage is narrower than its price/OHLCV chain coverage. A token or endpoint may also be unavailable under a particular Birdeye subscription. FOMOAI therefore treats missing data as unavailable rather than inventing a value.
