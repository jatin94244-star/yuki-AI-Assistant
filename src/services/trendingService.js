import { GoogleGenAI } from '@google/genai';
import { safeFetch } from '../utils/security.js';

const CATEGORY_CONFIG = {
  all: { youtubeCategoryId: '', searchQuery: 'trending tech ai finance viral today' },
  tech: { youtubeCategoryId: '28', searchQuery: 'trending technology gadgets 2026' },
  ai: { youtubeCategoryId: '28', searchQuery: 'trending ai tools automation news' },
  finance: { youtubeCategoryId: '25', searchQuery: 'stock market finance trending news' },
  business: { youtubeCategoryId: '25', searchQuery: 'side hustle business money trending' },
  gaming: { youtubeCategoryId: '20', searchQuery: 'trending gaming highlights viral' },
  entertainment: { youtubeCategoryId: '24', searchQuery: 'viral trending entertainment' },
  news: { youtubeCategoryId: '25', searchQuery: 'breaking world news trending' },
  manga: { youtubeCategoryId: '24', searchQuery: 'manga recap explained solo leveling jujutsu kaisen hindi' },
  anime: { youtubeCategoryId: '24', searchQuery: 'anime lore theory hidden power hindi' },
};

const FALLBACK_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'];

/**
 * Discovers top YouTube categories/trending videos and plans high-retention video scripts.
 */
export function createTrendingService({
  youtubeService,
  fetchImpl = fetch,
  getConfig = () => process.env,
  createGeminiClient = (apiKey) => new GoogleGenAI({ apiKey }),
  requestTimeoutMs = 35_000,
}) {
  async function discoverMangaTrends({ category = 'manga', customTopic = '', maxResults = 8 } = {}) {
    const mediaType = category === 'anime' ? 'ANIME' : 'MANGA';
    const mediaFields = `
              id title { english romaji } popularity chapters episodes genres
              description(asHtml: false)
              coverImage { extraLarge large }
              bannerImage
              characters(page: 1, perPage: 6, sort: [ROLE, FAVOURITES_DESC]) {
                nodes { name { full } image { large } }
              }
              relations(page: 1, perPage: 3) {
                edges {
                  node {
                    coverImage { extraLarge large }
                    bannerImage
                  }
                }
              }
              siteUrl
    `;
    const gql = customTopic
      ? `query ($search: String, $type: MediaType, $perPage: Int) {
          Page(page: 1, perPage: $perPage) {
            media(search: $search, type: $type, sort: POPULARITY_DESC) {
              ${mediaFields}
            }
          }
        }`
      : `query ($type: MediaType, $perPage: Int) {
          Page(page: 1, perPage: $perPage) {
            media(type: $type, sort: TRENDING_DESC) {
              ${mediaFields}
            }
          }
        }`;

    try {
      const res = await safeFetch(
        fetchImpl,
        'https://graphql.anilist.co',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            query: gql,
            variables: { type: mediaType, perPage: maxResults, ...(customTopic ? { search: customTopic } : {}) },
          }),
        },
        { timeoutMs: 12_000 },
      );
      if (res.ok) {
        const json = await res.json();
        const items = json?.data?.Page?.media || [];
        if (items.length > 0) {
          return {
            category,
            regionCode: 'GLOBAL',
            provider: 'anilist-trending-api',
            videos: items.map((m) => {
              const charImages = (m.characters?.nodes || [])
                .map((c) => c?.image?.large)
                .filter(Boolean);
              const relationImages = (m.relations?.edges || [])
                .flatMap((e) => [e?.node?.bannerImage, e?.node?.coverImage?.extraLarge, e?.node?.coverImage?.large])
                .filter(Boolean);
              const gallery = Array.from(
                new Set([
                  m.coverImage?.extraLarge,
                  m.bannerImage,
                  ...charImages,
                  ...relationImages,
                  m.coverImage?.large,
                ].filter(Boolean)),
              );
              return {
                videoId: `anilist-${m.id}`,
                title: m.title?.english || m.title?.romaji || 'Untitled Manga',
                channel: (m.genres || []).slice(0, 3).join(' · ') || mediaType,
                views: m.popularity ? `${Number(m.popularity).toLocaleString()} fans` : '',
                summary: String(m.description || '').replace(/<[^>]+>/g, '').slice(0, 260),
                thumbnail: m.coverImage?.extraLarge || m.coverImage?.large || '',
                bannerImage: m.bannerImage || m.coverImage?.extraLarge || '',
                gallery,
                url: m.siteUrl || '',
              };
            }),
          };
        }
      }
    } catch (err) {
      console.warn('[Trending] AniList lookup failed, falling back to YouTube search:', err.message);
    }

    const fallbackQ = customTopic
      ? `${String(customTopic).replace(/\s+/g, ' ').trim().slice(0, 80)} manga recap`
      : CATEGORY_CONFIG[category]?.searchQuery || 'trending manga';
    try {
      const searchRes = await youtubeService.search(fallbackQ, maxResults);
      return { category, regionCode: 'IN', provider: searchRes.provider, videos: searchRes.videos };
    } catch (err) {
      console.warn('[Trending] YouTube fallback failed for manga, using topic seed:', err.message);
      return {
        category,
        regionCode: 'IN',
        provider: 'topic-seed-fallback',
        videos: [
          {
            videoId: 'manga-seed',
            title: String(customTopic || 'Solo Leveling · Top Trending Manga').slice(0, 80),
            channel: 'Manga Lore',
            views: 'Trending',
            thumbnail: '',
          },
        ],
      };
    }
  }

  async function discoverTrending({ category = 'all', regionCode = 'IN', customTopic = '', maxResults = 8 } = {}) {
    const cleanCat = String(category || 'all').toLowerCase();
    if (cleanCat === 'manga' || cleanCat === 'anime') {
      return discoverMangaTrends({ category: cleanCat, customTopic, maxResults });
    }
    const catCfg = CATEGORY_CONFIG[cleanCat] || CATEGORY_CONFIG.all;
    const cfg = getConfig();

    if (cfg.YOUTUBE_API_KEY && !customTopic) {
      try {
        const qs = new URLSearchParams({
          part: 'snippet,statistics',
          chart: 'mostPopular',
          regionCode: regionCode || 'IN',
          maxResults: String(maxResults),
          key: cfg.YOUTUBE_API_KEY,
        });
        if (catCfg.youtubeCategoryId) {
          qs.set('videoCategoryId', catCfg.youtubeCategoryId);
        }

        const res = await safeFetch(fetchImpl, `https://www.googleapis.com/youtube/v3/videos?${qs}`, {}, { timeoutMs: 12_000 });
        if (res.ok) {
          const json = await res.json();
          const videos = (json.items || []).map((item) => ({
            videoId: item.id,
            title: item.snippet?.title || 'Untitled',
            channel: item.snippet?.channelTitle || '',
            views: item.statistics?.viewCount ? `${Number(item.statistics.viewCount).toLocaleString()} views` : '',
            publishedAt: item.snippet?.publishedAt || '',
            categoryId: item.snippet?.categoryId || '',
            url: `https://www.youtube.com/watch?v=${item.id}`,
            thumbnail: item.snippet?.thumbnails?.high?.url || '',
          }));
          return {
            category: cleanCat,
            regionCode,
            provider: 'youtube-most-popular-api',
            videos,
          };
        }
      } catch {
        // Fall through to web search / seed
      }
    }

    const query = customTopic ? String(customTopic).replace(/\s+/g, ' ').trim().slice(0, 100) : catCfg.searchQuery;
    try {
      const searchRes = await youtubeService.search(query, maxResults);
      return {
        category: cleanCat,
        regionCode,
        provider: searchRes.provider,
        videos: searchRes.videos,
      };
    } catch (err) {
      console.warn('[Trending] YouTube search failed, falling back to topic seed:', err.message);
      return {
        category: cleanCat,
        regionCode,
        provider: 'topic-seed-fallback',
        videos: [
          {
            videoId: `seed-${cleanCat}`,
            title: customTopic ? String(customTopic).slice(0, 90) : `${cleanCat.toUpperCase()} Breaking Trend Today`,
            channel: 'Trending Feed',
            views: 'Trending',
            thumbnail: '',
          },
        ],
      };
    }
  }

  function selectBackgroundUrls(trendingVideos = [], topicHint = '') {
    const cleanHint = String(topicHint || '').toLowerCase().trim();
    const matched = cleanHint
      ? trendingVideos.find((v) => {
          const title = String(v?.title || '').toLowerCase();
          return title && (cleanHint.includes(title) || title.includes(cleanHint));
        })
      : null;

    const ordered = [];
    if (matched) {
      if (Array.isArray(matched.gallery)) ordered.push(...matched.gallery);
      if (matched.bannerImage) ordered.push(matched.bannerImage);
      if (matched.thumbnail) ordered.push(matched.thumbnail);
    }
    for (const v of trendingVideos) {
      if (Array.isArray(v?.gallery)) ordered.push(...v.gallery);
      if (v?.bannerImage) ordered.push(v.bannerImage);
      if (v?.thumbnail) ordered.push(v.thumbnail);
    }
    return Array.from(new Set(ordered.filter(Boolean))).slice(0, 6);
  }

  function buildFallbackPlan({ trendingVideos, category, format, customTopic, language = 'hi' }) {
    const top = trendingVideos[0] || { title: customTopic || `${category.toUpperCase()} Breakthrough` };
    const topicTitle = customTopic || top.title.slice(0, 52);
    const isShort = format !== 'landscape';
    const isHindi = language === 'hi' || language === 'hinglish';

    const scenes = isHindi
      ? [
          {
            headline: language === 'hi' ? 'रुकिए! यह देखिए' : 'WAIT! DEKHO YEH',
            caption: language === 'hi' ? `${topicTitle} अभी ट्रेंड में क्यों है?` : `${topicTitle} abhi viral kyun hai?`,
            narration: `रुकिए! क्या आपने देखा कि ${topicTitle} अभी पूरे इंटरनेट पर क्यों वायरल हो रहा है?`,
          },
          {
            headline: language === 'hi' ? 'असली कारण' : 'ASLI REASON',
            caption: language === 'hi' ? 'ज़्यादातर लोग यह बड़ा बदलाव मिस कर रहे हैं' : 'Log yeh bada badlav miss kar rahe hain',
            narration: `ज़्यादातर लोग सिर्फ़ ऊपर से देख रहे हैं, लेकिन असल में यह ट्रेंड गेम पूरी तरह बदल रहा है।`,
          },
          {
            headline: language === 'hi' ? 'स्मार्ट मूव' : 'SMART MOVE',
            caption: language === 'hi' ? 'जो पहले एक्शन लेगा, वही आगे बढ़ेगा' : 'Jo pehle action lega wahi jeetega',
            narration: `जो लोग सही समय पर इस बदलाव को समझ लेते हैं, वही सबसे तेज़ आगे बढ़ते हैं।`,
          },
          {
            headline: language === 'hi' ? 'अभी सब्सक्राइब करें' : 'SUBSCRIBE NOW',
            caption: language === 'hi' ? 'रोज़ ऐसी तेज़ अपडेट के लिए जुड़ें' : 'Roz aisi fast updates ke liye follow karein',
            narration: isShort
              ? `रोज़ ऐसे ही ट्रेंडिंग और काम के वीडियो के लिए अभी चैनल को सब्सक्राइब करें।`
              : `कमेंट में बताएं कि अगला वीडियो किस टॉपिक पर चाहिए और चैनल को सब्सक्राइब ज़रूर करें।`,
          },
        ]
      : [
          {
            headline: 'STOP SCROLLING',
            caption: `Why ${topicTitle} is exploding right now`,
            narration: `Stop scrolling! Here is why everyone is talking about ${topicTitle} right now.`,
          },
          {
            headline: 'WHAT CHANGED',
            caption: 'The real shift nobody noticed yet',
            narration: `This trend just surged across YouTube because it changes how creators and investors move fast.`,
          },
          {
            headline: 'KEY TAKEAWAY',
            caption: 'Early movers capture the biggest upside',
            narration: `The winners are automating research, packaging, and execution before everyone else catches up.`,
          },
          {
            headline: 'YOUR NEXT MOVE',
            caption: 'Subscribe for daily high-signal drops',
            narration: isShort
              ? `Subscribe for daily high-signal breakdowns and check the pinned strategy.`
              : `Subscribe and drop a comment with the next topic you want broken down.`,
          },
        ];

    return {
      topic: topicTitle,
      category,
      language,
      title: isHindi ? `${topicTitle.slice(0, 42)} का सच! #shorts` : `${topicTitle.slice(0, 48)} Explained`,
      thumbnailText: isHindi ? 'बड़ा खुलासा!' : 'TRENDING NOW',
      description: `Automated breakdown of trending topic: ${topicTitle}.\n\n#shorts #trending #${category}`,
      tags: [category, 'trending', 'viral', language, isShort ? 'shorts' : 'explainer'],
      backgroundUrls: selectBackgroundUrls(trendingVideos, topicTitle),
      scenes,
      plannedBy: 'deterministic-fallback',
    };
  }

  function getLanguageInstructions(language = 'hi') {
    if (language === 'hi') {
      return 'LANGUAGE: Write narration, headline, caption, title, and thumbnailText in natural, punchy conversational HINDI (Devanagari script like "आज हम बात करेंगे...") suitable for Indian YouTube Shorts.';
    }
    if (language === 'hinglish') {
      return 'LANGUAGE: Write "narration" in natural spoken HINDI Devanagari script (for crisp voice pronunciation), while keeping "headline", "caption", "title", and "thumbnailText" in punchy HINGLISH / English Roman script (like "WAIT! YEH DEKHO", "SECRET POWER UNLOCKED").';
    }
    return 'LANGUAGE: Write everything in crisp, high-energy English.';
  }

  async function generateJsonWithFallback(prompt, language = 'hi') {
    const cfg = getConfig();
    if (!cfg.GEMINI_API_KEY) return null;

    const ai = createGeminiClient(cfg.GEMINI_API_KEY);
    const model = cfg.GEMINI_MODEL || 'gemini-3.8-flash';
    const candidates = Array.from(new Set([model, ...FALLBACK_MODELS]));

    for (const candidate of candidates) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const ac = new AbortController();
        let timerId;
        try {
          const res = await Promise.race([
            ai.models.generateContent({
              model: candidate,
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              config: { temperature: 0.72, responseMimeType: 'application/json', abortSignal: ac.signal },
            }),
            new Promise((_, reject) => {
              timerId = setTimeout(() => {
                ac.abort();
                const err = new Error('Gemini planning request timed out.');
                err.code = 'ETIMEDOUT';
                reject(err);
              }, requestTimeoutMs);
            }),
          ]);
          const raw = String(res.text || '').trim().replace(/^```json\s*/i, '').replace(/```$/, '');
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            console.log(`[Trending] Script planned using ${candidate} (${language})`);
            return { parsed, modelUsed: candidate };
          }
          break;
        } catch (err) {
          const rawMsg = String(err?.cause?.code || err?.code || err?.cause?.message || err?.message || '');
          const lower = rawMsg.toLowerCase();
          const isTimeout = err?.code === 'ETIMEDOUT' || lower.includes('timed out') || lower.includes('timeout');
          const isBusy =
            isTimeout ||
            rawMsg.includes('503') ||
            rawMsg.includes('UNAVAILABLE') ||
            lower.includes('fetch failed');
          console.warn(
            isBusy
              ? `[Trending] ${candidate} ${isTimeout ? 'timed out' : 'busy/unavailable'}, trying fallback...`
              : `[Trending] ${candidate} failed: ${rawMsg.slice(0, 140)}`,
          );
          if (!isTimeout && attempt === 0 && lower.includes('fetch failed')) {
            await new Promise((r) => setTimeout(r, 500));
            continue;
          }
          break;
        } finally {
          clearTimeout(timerId);
        }
      }
    }
    return null;
  }

  function splitStoryIntoSegments(storyText, maxPanels = 6) {
    const clean = String(storyText || '').replace(/\r\n/g, '\n').trim();
    if (!clean) return [];

    // 1. Blank-line paragraphs or explicit "Panel N:" / "Scene N:" blocks
    const byParagraph = clean
      .split(/\n\s*\n+/)
      .map((p) => p.replace(/^(?:panel|scene|part)\s*\d+\s*[:.-]\s*/i, '').trim())
      .filter(Boolean);
    if (byParagraph.length >= 2) {
      return byParagraph.slice(0, maxPanels);
    }

    // 2. Single-newline lines if user wrote 2+ distinct lines
    const byLines = clean
      .split(/\n+/)
      .map((l) => l.replace(/^(?:panel|scene|part)\s*\d+\s*[:.-]\s*/i, '').trim())
      .filter(Boolean);
    if (byLines.length >= 2) {
      return byLines.slice(0, maxPanels);
    }

    // 3. Single continuous block -> balanced sentence groups (3 to 5 panels)
    const sentences = clean
      .split(/(?<=[।.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length <= 1) return [clean];

    const targetPanels = Math.min(maxPanels, Math.max(2, Math.min(5, sentences.length)));
    const chunks = Array.from({ length: targetPanels }, () => []);
    sentences.forEach((s, idx) => {
      const bucket = Math.min(targetPanels - 1, Math.floor((idx * targetPanels) / sentences.length));
      chunks[bucket].push(s);
    });
    return chunks.map((g) => g.join(' ')).filter(Boolean);
  }

  function buildFallbackCustomScenes(segments, language = 'hi') {
    const isHindi = language === 'hi' || language === 'hinglish';
    const hiHeads = ['शुरुआत', 'असली मोड़', 'बड़ा रहस्य', 'धमाकेदार सच', 'क्लाइमेक्स', 'आगे क्या?'];
    const enHeads = ['THE HOOK', 'THE TWIST', 'HIDDEN TRUTH', 'STAKES RISE', 'CLIMAX', 'WHAT NEXT?'];
    return segments.map((seg, i) => {
      const words = seg.split(/\s+/).filter(Boolean);
      const caption = words.slice(0, 9).join(' ') + (words.length > 9 ? '...' : '');
      const headline = (language === 'hi' ? hiHeads : enHeads)[i % 6] || (isHindi ? `पैनल ${i + 1}` : `PANEL ${i + 1}`);
      return {
        headline,
        caption: caption.slice(0, 80),
        narration: seg,
      };
    });
  }

  async function planVideoFromTrends({ trendingVideos = [], category = 'all', format = 'shorts', customTopic = '', language = 'hi' }) {
    const trendList = trendingVideos
      .slice(0, 8)
      .map(
        (v, i) =>
          `${i + 1}. "${v.title}" (${v.channel || 'unknown'}, ${v.views || 'n/a'})${v.summary ? ` — Plot: ${v.summary}` : ''}`,
      )
      .join('\n');

    const isMangaMode = category === 'manga' || category === 'anime';
    const nicheInstructions = isMangaMode
      ? 'STYLE: Faceless Manga/Anime Storyteller. Tell a dramatic cliffhanger mini-story, secret character lore, or shocking chapter twist based on the trending manga/anime. Build suspense in Scene 1, escalate stakes in Scenes 2-3, and end with a cliffhanger/subscribe hook.'
      : 'STYLE: High-retention viral trend breakdown.';

    const prompt = [
      `You are an elite viral YouTube strategist and scriptwriter.`,
      `Category: ${category}. Format: ${format === 'landscape' ? '60-90s landscape video' : '35-45s vertical YouTube Short'}.`,
      nicheInstructions,
      getLanguageInstructions(language),
      customTopic ? `Requested focus topic: ${customTopic}` : 'Pick the single highest-potential trending angle from the list below.',
      '',
      'Trending YouTube videos right now:',
      trendList || 'None fetched; generate a timely viral topic for this category.',
      '',
      'Return ONLY valid JSON matching this exact schema (no markdown fences):',
      '{',
      '  "topic": "short topic name",',
      '  "title": "compelling YouTube title under 58 chars (include #shorts if shorts)",',
      '  "thumbnailText": "2-4 punchy uppercase words that do NOT repeat the title words",',
      '  "description": "2-3 sentence SEO YouTube description with relevant hashtags",',
      '  "tags": ["tag1", "tag2", "tag3", "tag4", "tag5"],',
      '  "scenes": [',
      '    { "headline": "2-4 WORD IMPACT HOOK", "caption": "Short 5-9 word on-screen subtitle", "narration": "1-2 crisp spoken sentences for voiceover." }',
      '  ]',
      '}',
      'Create exactly 4 or 5 scenes. Make scene 1 an explosive pattern-interrupt hook.',
    ].join('\n');

    const aiOut = await generateJsonWithFallback(prompt, language);
    if (aiOut?.parsed?.title && Array.isArray(aiOut?.parsed?.scenes) && aiOut.parsed.scenes.length > 0) {
      const { parsed, modelUsed } = aiOut;
      return {
        topic: parsed.topic || category,
        category,
        language,
        title: String(parsed.title).slice(0, 95),
        thumbnailText: String(parsed.thumbnailText || 'WATCH THIS').slice(0, 40),
        description: String(parsed.description || parsed.title),
        tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 12) : [category, 'trending', language],
        backgroundUrls: selectBackgroundUrls(trendingVideos, `${parsed.topic || ''} ${parsed.title || ''} ${customTopic || ''}`),
        scenes: parsed.scenes.slice(0, 6).map((s) => ({
          headline: String(s.headline || 'KEY INSIGHT').slice(0, 45),
          caption: String(s.caption || s.narration || '').slice(0, 80),
          narration: String(s.narration || '').trim(),
        })),
        plannedBy: modelUsed,
      };
    }

    return buildFallbackPlan({ trendingVideos, category, format, customTopic, language });
  }

  async function planVideoFromCustomStory({
    storyText,
    titleHint = '',
    category = 'manga',
    format = 'shorts',
    language = 'hi',
    trendingVideos = [],
    customImages = [],
    exactNarration = false,
  }) {
    const cleanStory = String(storyText || '').trim();
    if (!cleanStory) throw new Error('Custom story text is empty.');

    const isShort = format !== 'landscape';
    const segments = splitStoryIntoSegments(cleanStory, 6);
    const topicLabel = String(titleHint || cleanStory.split(/[\n।.!?]/)[0] || category).trim().slice(0, 52);

    const userImgs = Array.isArray(customImages) ? customImages.filter(Boolean) : [];
    const autoImgs = selectBackgroundUrls(trendingVideos, `${titleHint || ''} ${topicLabel}`);
    const mergedBackgrounds = Array.from(new Set([...userImgs, ...autoImgs])).slice(0, 8);

    const prompt = exactNarration
      ? [
          `You are a YouTube Shorts packaging & subtitle assistant.`,
          `The creator provided ${segments.length} EXACT story panels below. DO NOT change the story or rewrite narration.`,
          `Category: ${category}. Format: ${format}.`,
          getLanguageInstructions(language),
          titleHint ? `Story title/topic hint: ${titleHint}` : '',
          '',
          'Creator panels:',
          ...segments.map((seg, i) => `Panel ${i + 1}: "${seg}"`),
          '',
          `Return ONLY valid JSON with title, thumbnailText (2-4 words), description, tags, and EXACTLY ${segments.length} scenes containing ONLY "headline" (2-4 punchy words) and "caption" (5-9 word subtitle) for each corresponding panel.`,
        ].join('\n')
      : [
          `You are an elite viral storyteller and script adapter.`,
          `Adapt ONLY the creator's story below into 4 to 6 dramatic video panels. Stay 100% faithful to their characters, plot, and twist — DO NOT invent a different story.`,
          `Category: ${category}. Format: ${isShort ? 'vertical YouTube Short' : 'landscape YouTube video'}.`,
          getLanguageInstructions(language),
          titleHint ? `Story title/topic hint: ${titleHint}` : '',
          '',
          `Creator's story:`,
          cleanStory,
          '',
          'Return ONLY valid JSON: { "topic", "title", "thumbnailText", "description", "tags": [], "scenes": [{ "headline", "caption", "narration" }] }.',
        ].join('\n');

    const aiOut = await generateJsonWithFallback(prompt, language);
    const fallbackScenes = buildFallbackCustomScenes(segments, language);

    if (aiOut?.parsed?.title) {
      const { parsed, modelUsed } = aiOut;
      const aiScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
      const finalScenes = exactNarration
        ? segments.map((seg, i) => ({
            headline: String(aiScenes[i]?.headline || fallbackScenes[i].headline).slice(0, 45),
            caption: String(aiScenes[i]?.caption || fallbackScenes[i].caption).slice(0, 80),
            narration: seg,
          }))
        : (aiScenes.length > 0 ? aiScenes.slice(0, 6) : fallbackScenes).map((s, i) => ({
            headline: String(s.headline || fallbackScenes[i % fallbackScenes.length].headline).slice(0, 45),
            caption: String(s.caption || s.narration || '').slice(0, 80),
            narration: String(s.narration || segments[i] || '').trim(),
          }));

      return {
        topic: parsed.topic || topicLabel,
        category,
        language,
        title: String(parsed.title).slice(0, 95),
        thumbnailText: String(parsed.thumbnailText || 'WATCH THIS').slice(0, 40),
        description: String(parsed.description || cleanStory.slice(0, 220)),
        tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 12) : [category, 'story', language],
        backgroundUrls: mergedBackgrounds,
        scenes: finalScenes,
        plannedBy: exactNarration ? `custom-story-exact (${modelUsed})` : `custom-story (${modelUsed})`,
      };
    }

    return {
      topic: topicLabel,
      category,
      language,
      title: `${topicLabel.slice(0, 52)}${isShort ? ' #shorts' : ''}`,
      thumbnailText: language === 'hi' ? 'पूरी कहानी!' : 'FULL STORY!',
      description: `${cleanStory.slice(0, 220)}\n\n#${category} ${isShort ? '#shorts' : ''}`,
      tags: [category, 'story', language, isShort ? 'shorts' : 'storytelling'],
      backgroundUrls: mergedBackgrounds,
      scenes: fallbackScenes,
      plannedBy: exactNarration ? 'custom-story-exact' : 'custom-story-fallback',
    };
  }

  return {
    CATEGORY_CONFIG,
    discoverTrending,
    planVideoFromTrends,
    planVideoFromCustomStory,
  };
}
