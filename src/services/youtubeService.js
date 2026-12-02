import { safeFetch } from '../utils/security.js';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * YouTube search and playback metadata service.
 * Uses YouTube Data API v3 when YOUTUBE_API_KEY is configured,
 * and falls back to parsing YouTube search page initial data without an API key.
 */
export function createYoutubeService({ fetchImpl = fetch, getConfig = () => process.env } = {}) {
  function formatVideo(item) {
    const videoId = item.videoId;
    return {
      videoId,
      title: item.title,
      channel: item.channel || 'Unknown channel',
      duration: item.duration || '',
      views: item.views || '',
      thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1`,
    };
  }

  function extractFromInitialData(html, maxResults) {
    const marker = 'var ytInitialData = ';
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) return [];

    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf(';</script>', jsonStart);
    if (endIdx === -1) return [];

    const raw = html.slice(jsonStart, endIdx);
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      return [];
    }

    const sections =
      data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];

    const results = [];
    for (const section of sections) {
      const items = section?.itemSectionRenderer?.contents || [];
      for (const entry of items) {
        const vr = entry.videoRenderer;
        if (!vr?.videoId) continue;
        const title = vr.title?.runs?.map((r) => r.text).join('') || 'Untitled';
        const channel = vr.ownerText?.runs?.map((r) => r.text).join('') || '';
        const duration = vr.lengthText?.simpleText || '';
        const views = vr.shortViewCountText?.simpleText || vr.viewCountText?.simpleText || '';
        const thumbnails = vr.thumbnail?.thumbnails || [];
        const thumbnail = thumbnails[thumbnails.length - 1]?.url || '';
        results.push(formatVideo({ videoId: vr.videoId, title, channel, duration, views, thumbnail }));
        if (results.length >= maxResults) return results;
      }
    }
    return results;
  }

  async function search(query, maxResults = 5) {
    const trimmed = String(query || '').replace(/\s+/g, ' ').trim();
    if (!trimmed) throw new Error('YouTube search query is required.');
    const safeQuery = trimmed.slice(0, 120);
    const limit = Math.min(10, Math.max(1, Number(maxResults) || 5));

    const apiKey = getConfig().YOUTUBE_API_KEY;
    if (apiKey) {
      try {
        const apiUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=${limit}&q=${encodeURIComponent(safeQuery)}&key=${encodeURIComponent(apiKey)}`;
        const res = await safeFetch(fetchImpl, apiUrl, {}, { timeoutMs: 10_000 });
        if (res.ok) {
          const json = await res.json();
          const items = (json.items || [])
            .filter((it) => it.id?.videoId)
            .map((it) =>
              formatVideo({
                videoId: it.id.videoId,
                title: it.snippet?.title || 'Untitled',
                channel: it.snippet?.channelTitle || '',
                thumbnail: it.snippet?.thumbnails?.high?.url || it.snippet?.thumbnails?.default?.url || '',
              }),
            );
          return { query: trimmed, provider: 'youtube-data-api', videos: items };
        }
      } catch {
        // Fall through to web search
      }
    }

    const webUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(safeQuery)}`;
    const webRes = await safeFetch(
      fetchImpl,
      webUrl,
      {
        headers: {
          'User-Agent': USER_AGENT,
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: 'SOCS=CAI',
        },
      },
      { timeoutMs: 12_000 },
    );
    if (!webRes.ok) {
      throw new Error(`YouTube search failed with HTTP ${webRes.status}.`);
    }
    const html = await webRes.text();
    const videos = extractFromInitialData(html, limit);
    return { query: trimmed, provider: 'youtube-web', videos };
  }

  return { search, formatVideo };
}
