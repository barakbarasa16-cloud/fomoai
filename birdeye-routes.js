const BIRDEYE_BASE = "https://public-api.birdeye.so";
const SUPPORTED_CHAINS = new Set([
  "solana", "ethereum", "bsc", "base", "robinhood", "arc", "sui",
  "mantle", "hyperevm", "arbitrum", "avalanche", "optimism",
  "polygon", "zksync", "monad", "aptos", "fogo", "megaeth"
]);
const MEME_CHAINS = new Set(["solana", "bsc", "monad", "robinhood"]);
const OHLCV_TYPES = new Set([
  "1s", "15s", "30s", "1m", "3m", "5m", "15m", "30m",
  "1H", "2H", "4H", "6H", "8H", "12H", "1D", "3D", "1W", "1M"
]);
const MEME_SORTS = new Set([
  "progress_percent", "graduated_time", "creation_time", "liquidity",
  "market_cap", "fdv", "recent_listing_time", "last_trade_unix_time",
  "holder", "volume_1m_usd", "volume_5m_usd", "volume_30m_usd",
  "volume_1h_usd", "volume_2h_usd", "volume_4h_usd", "volume_8h_usd",
  "volume_24h_usd", "volume_7d_usd", "volume_30d_usd",
  "price_change_1m_percent", "price_change_5m_percent",
  "price_change_30m_percent", "price_change_1h_percent",
  "price_change_2h_percent", "price_change_4h_percent",
  "price_change_8h_percent", "price_change_24h_percent",
  "price_change_7d_percent", "price_change_30d_percent",
  "trade_1m_count", "trade_5m_count", "trade_30m_count",
  "trade_1h_count", "trade_2h_count", "trade_4h_count",
  "trade_8h_count", "trade_24h_count", "trade_7d_count",
  "trade_30d_count", "global_fees_paid"
]);

async function birdeyeGet(path, chain, params, apiKey) {
  const url = new URL(BIRDEYE_BASE + path);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  const response = await fetch(url, {
    headers: { "X-API-KEY": apiKey, "x-chain": chain, Accept: "application/json" },
    signal: AbortSignal.timeout(12000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.success === false) {
    const error = new Error(body.message || "Birdeye request failed");
    error.status = response.status || 502;
    throw error;
  }
  return body;
}

export function registerBirdeyeRoutes(app, auth) {
  app.get("/api/birdeye/status", auth, (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({
      configured: Boolean(process.env.BIRDEYE_API_KEY),
      provider: "Birdeye Data",
      marketDiscoveryChains: [...MEME_CHAINS],
      chartChains: [...SUPPORTED_CHAINS]
    });
  });

  app.get("/api/birdeye/meme-list", auth, async (req, res) => {
    const apiKey = process.env.BIRDEYE_API_KEY;
    if (!apiKey) return res.status(503).json({ error: "Birdeye is not configured. Add BIRDEYE_API_KEY to the server environment." });
    const chain = String(req.query.chain || "solana").toLowerCase();
    if (!MEME_CHAINS.has(chain)) return res.status(400).json({ error: "Meme discovery is currently supported by Birdeye on Solana, BNB Chain, Monad and Robinhood." });
    const sortBy = String(req.query.sort_by || "volume_24h_usd");
    if (!MEME_SORTS.has(sortBy)) return res.status(400).json({ error: "Unsupported meme-list sort field." });
    const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit || "100", 10) || 100));
    const offset = Math.max(0, Math.min(10000, Number.parseInt(req.query.offset || "0", 10) || 0));
    try {
      const body = await birdeyeGet("/defi/v3/token/meme/list", chain, {
        sort_by: sortBy,
        sort_type: req.query.sort_type === "asc" ? "asc" : "desc",
        limit,
        offset,
        source: "all"
      }, apiKey);
      res.set("Cache-Control", "private, max-age=8, stale-while-revalidate=15");
      res.json({ provider: "birdeye", chain, updatedAt: new Date().toISOString(), ...(body.data || {}) });
    } catch (error) {
      console.error("Birdeye meme-list:", error.message);
      res.status(error.status === 401 || error.status === 403 || error.status === 429 ? error.status : 502)
        .json({ error: error.message || "Birdeye meme discovery is temporarily unavailable." });
    }
  });

  app.get("/api/birdeye/price", auth, async (req, res) => {
    const apiKey = process.env.BIRDEYE_API_KEY;
    if (!apiKey) return res.status(503).json({ error: "Birdeye is not configured. Add BIRDEYE_API_KEY to the server environment." });
    const chain = String(req.query.chain || "solana").toLowerCase();
    const address = String(req.query.address || "").trim();
    if (!SUPPORTED_CHAINS.has(chain)) return res.status(400).json({ error: "Unsupported Birdeye chain." });
    if (!address || address.length > 128 || !/^[a-zA-Z0-9._:-]+$/.test(address)) return res.status(400).json({ error: "A valid token address is required." });
    try {
      const body = await birdeyeGet("/defi/price", chain, { address, include_liquidity: "true" }, apiKey);
      const data = body.data || {};
      if (!Number.isFinite(Number(data.value))) return res.status(404).json({ error: "Birdeye has no current price for this token." });
      res.set("Cache-Control", "private, max-age=5, stale-while-revalidate=5");
      res.json({
        provider: "birdeye", chain, address,
        price: Number(data.value),
        liquidityUsd: Number(data.liquidity || 0),
        priceChange24h: Number(data.priceChange24h || 0),
        updatedAt: data.updateHumanTime || new Date().toISOString(),
        updateUnixTime: Number(data.updateUnixTime || 0)
      });
    } catch (error) {
      console.error("Birdeye price:", error.message);
      res.status(error.status === 401 || error.status === 403 || error.status === 429 ? error.status : 502)
        .json({ error: error.message || "Birdeye price is temporarily unavailable." });
    }
  });

  app.get("/api/birdeye/ohlcv", auth, async (req, res) => {
    const apiKey = process.env.BIRDEYE_API_KEY;
    if (!apiKey) return res.status(503).json({ error: "Birdeye is not configured. Add BIRDEYE_API_KEY to the server environment." });
    const chain = String(req.query.chain || "solana").toLowerCase();
    const address = String(req.query.address || "").trim();
    const type = String(req.query.type || "1m");
    if (!SUPPORTED_CHAINS.has(chain)) return res.status(400).json({ error: "Unsupported Birdeye chain." });
    if (!address || address.length > 128 || !/^[a-zA-Z0-9._:-]+$/.test(address)) return res.status(400).json({ error: "A valid token address is required." });
    if (!OHLCV_TYPES.has(type)) return res.status(400).json({ error: "Unsupported candle interval." });
    const count = Math.max(25, Math.min(1000, Number.parseInt(req.query.count || "240", 10) || 240));
    try {
      const body = await birdeyeGet("/defi/v3/ohlcv", chain, {
        address, type, mode: "count", time_to: Math.floor(Date.now() / 1000),
        count_limit: count, padding: "false", outlier: "true",
        ...(chain === "solana" ? { currency: "usd" } : {})
      }, apiKey);
      const items = Array.isArray(body.data?.items) ? body.data.items : [];
      res.set("Cache-Control", "private, max-age=4, stale-while-revalidate=8");
      res.json({
        provider: "birdeye",
        chain,
        address,
        type,
        updatedAt: new Date().toISOString(),
        candles: items.map(c => ({
          time: Number(c.unix_time),
          open: Number(c.o),
          high: Number(c.h),
          low: Number(c.l),
          close: Number(c.c),
          volume: Number(c.v_usd ?? c.v ?? 0)
        })).filter(c => Number.isFinite(c.time) && c.time > 0 && [c.open,c.high,c.low,c.close].every(v => Number.isFinite(v) && v > 0)).sort((a,b) => a.time-b.time)
      });
    } catch (error) {
      console.error("Birdeye OHLCV:", error.message);
      res.status(error.status === 401 || error.status === 403 || error.status === 429 ? error.status : 502)
        .json({ error: error.message || "Birdeye candle data is temporarily unavailable." });
    }
  });
}
