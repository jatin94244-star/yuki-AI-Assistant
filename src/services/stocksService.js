import { safeFetch } from '../utils/security.js';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) UltronAssistant/1.0';

/**
 * Real-time stock quote and market history service using Yahoo Finance
 * with optional Alpha Vantage fallback.
 */
export function createStocksService({ fetchImpl = fetch, getConfig = () => process.env, cacheTtlMs = 30_000 } = {}) {
  const quoteCache = new Map();

  async function resolveSymbol(query) {
    const cleaned = String(query || '').trim();
    if (!cleaned) throw new Error('Stock symbol or company name is required.');

    // Direct ticker heuristic (e.g. AAPL, NVDA, TSLA, BTC-USD, RELIANCE.NS)
    if (/^[A-Za-z0-9.\-^=]{1,12}$/.test(cleaned) && !cleaned.includes(' ')) {
      return cleaned.toUpperCase();
    }

    const searchUrl = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(cleaned)}&quotesCount=3&newsCount=0`;
    const res = await safeFetch(fetchImpl, searchUrl, { headers: { 'User-Agent': USER_AGENT } }, { timeoutMs: 10_000 });
    if (!res.ok) {
      return cleaned.toUpperCase();
    }
    const data = await res.json();
    const first = data?.quotes?.find((q) => q.symbol);
    return first ? first.symbol : cleaned.toUpperCase();
  }

  async function getQuote(symbolOrName, range = '5d', interval = '1d') {
    const symbol = await resolveSymbol(symbolOrName);
    const cacheKey = `${symbol}:${range}:${interval}`;
    const cached = quoteCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return { ...cached.data, cached: true };
    }

    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`;
    const res = await safeFetch(fetchImpl, url, { headers: { 'User-Agent': USER_AGENT } }, { timeoutMs: 10_000 });

    if (res.ok) {
      const json = await res.json();
      const result = json?.chart?.result?.[0];
      if (result?.meta) {
        const meta = result.meta;
        const price = meta.regularMarketPrice ?? meta.previousClose;
        const prevClose = meta.chartPreviousClose ?? meta.previousClose ?? price;
        const change = price != null && prevClose != null ? Number((price - prevClose).toFixed(2)) : 0;
        const changePercent = prevClose ? Number(((change / prevClose) * 100).toFixed(2)) : 0;

        const timestamps = result.timestamp || [];
        const closes = result.indicators?.quote?.[0]?.close || [];
        const history = timestamps
          .map((ts, idx) => ({
            time: new Date(ts * 1000).toISOString(),
            close: closes[idx] != null ? Number(closes[idx].toFixed(2)) : null,
          }))
          .filter((pt) => pt.close !== null);

        const payload = {
          symbol: meta.symbol || symbol,
          name: meta.shortName || meta.longName || symbol,
          currency: meta.currency || 'USD',
          exchange: meta.exchangeName || '',
          price: price != null ? Number(price.toFixed(2)) : null,
          previousClose: prevClose != null ? Number(prevClose.toFixed(2)) : null,
          change,
          changePercent,
          dayHigh: meta.regularMarketDayHigh != null ? Number(meta.regularMarketDayHigh.toFixed(2)) : null,
          dayLow: meta.regularMarketDayLow != null ? Number(meta.regularMarketDayLow.toFixed(2)) : null,
          marketState: meta.marketState || 'UNKNOWN',
          history,
          provider: 'yahoo-finance',
        };
        if (quoteCache.size > 200) quoteCache.clear();
        quoteCache.set(cacheKey, { data: payload, expiresAt: Date.now() + cacheTtlMs });
        return payload;
      }
    }

    // Optional Alpha Vantage fallback
    const apiKey = getConfig().ALPHAVANTAGE_API_KEY;
    if (apiKey) {
      const avUrl = `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(apiKey)}`;
      const avRes = await safeFetch(fetchImpl, avUrl, {}, { timeoutMs: 10_000 });
      if (avRes.ok) {
        const avJson = await avRes.json();
        const q = avJson?.['Global Quote'];
        if (q && q['05. price']) {
          const price = Number(q['05. price']);
          const prevClose = Number(q['08. previous close'] || price);
          const change = Number(q['09. change'] || 0);
          const changePercent = parseFloat(String(q['10. change percent'] || '0').replace('%', ''));
          return {
            symbol,
            name: symbol,
            currency: 'USD',
            exchange: '',
            price: Number(price.toFixed(2)),
            previousClose: Number(prevClose.toFixed(2)),
            change: Number(change.toFixed(2)),
            changePercent: Number(changePercent.toFixed(2)),
            dayHigh: q['03. high'] ? Number(q['03. high']) : null,
            dayLow: q['04. low'] ? Number(q['04. low']) : null,
            marketState: 'REGULAR',
            history: [],
            provider: 'alphavantage',
          };
        }
      }
    }

    throw new Error(`Unable to fetch stock data for "${symbolOrName}".`);
  }

  return { getQuote, resolveSymbol };
}
