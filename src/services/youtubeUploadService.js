import fs from 'node:fs';
import { Readable } from 'node:stream';
import { safeFetch } from '../utils/security.js';

/**
 * Official YouTube Data API v3 resumable uploader using Google OAuth 2.0.
 */
export function createYoutubeUploadService({ fetchImpl = fetch, getConfig = () => process.env } = {}) {
  function isConfigured(refreshTokenOverride = '') {
    const cfg = getConfig();
    return Boolean(cfg.GOOGLE_CLIENT_ID && cfg.GOOGLE_CLIENT_SECRET && (refreshTokenOverride || cfg.GOOGLE_REFRESH_TOKEN));
  }

  async function getAccessToken(refreshTokenOverride = '') {
    const cfg = getConfig();
    const refreshToken = refreshTokenOverride || cfg.GOOGLE_REFRESH_TOKEN;
    if (!cfg.GOOGLE_CLIENT_ID || !cfg.GOOGLE_CLIENT_SECRET || !refreshToken) {
      throw new Error(
        'YouTube OAuth upload requires GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REFRESH_TOKEN (with youtube.upload scope) in Settings / Keys or on the channel profile.',
      );
    }

    const body = new URLSearchParams({
      client_id: cfg.GOOGLE_CLIENT_ID,
      client_secret: cfg.GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });

    const res = await safeFetch(
      fetchImpl,
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      },
      { timeoutMs: 15_000 },
    );

    const data = await res.json();
    if (!res.ok || !data.access_token) {
      throw new Error(data?.error_description || data?.error || `Google OAuth failed (${res.status}).`);
    }
    return data.access_token;
  }

  async function uploadVideo({
    filePath,
    thumbnailPath = '',
    title,
    description = '',
    tags = [],
    categoryId = '28',
    privacyStatus = 'private',
    refreshToken = '',
  }) {
    if (!filePath || !fs.existsSync(filePath)) {
      throw new Error('Rendered MP4 file not found on disk.');
    }

    const allowedPrivacy = ['private', 'unlisted', 'public'];
    const safePrivacy = allowedPrivacy.includes(privacyStatus) ? privacyStatus : 'private';
    const token = await getAccessToken(refreshToken);
    const fileSize = fs.statSync(filePath).size;

    const metadata = {
      snippet: {
        title: String(title || 'Automated Video').slice(0, 100),
        description: String(description || ''),
        tags: Array.isArray(tags) ? tags.slice(0, 15) : [],
        categoryId: String(categoryId || '28'),
      },
      status: {
        privacyStatus: safePrivacy,
        selfDeclaredMadeForKids: false,
      },
    };

    const initRes = await safeFetch(
      fetchImpl,
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': String(fileSize),
          'X-Upload-Content-Type': 'video/mp4',
        },
        body: JSON.stringify(metadata),
      },
      { timeoutMs: 20_000 },
    );

    if (!initRes.ok) {
      const errTxt = await initRes.text().catch(() => '');
      throw new Error(`YouTube upload init failed (${initRes.status}): ${errTxt.slice(0, 220)}`);
    }

    const uploadUrl = initRes.headers.get('location');
    if (!uploadUrl) {
      throw new Error('YouTube did not return a resumable upload Location header.');
    }

    // Stream video from disk when using real fetch to avoid loading large MP4s into heap RAM
    const useStream = fetchImpl === fetch;
    const uploadBody = useStream ? Readable.toWeb(fs.createReadStream(filePath)) : fs.readFileSync(filePath);
    const putRes = await safeFetch(
      fetchImpl,
      uploadUrl,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Length': String(fileSize),
        },
        body: uploadBody,
        ...(useStream ? { duplex: 'half' } : {}),
      },
      { timeoutMs: 300_000 },
    );

    const uploaded = await putRes.json().catch(() => ({}));
    if (!putRes.ok || !uploaded.id) {
      throw new Error(uploaded?.error?.message || `YouTube video binary upload failed (${putRes.status}).`);
    }

    // Best-effort custom thumbnail upload
    let thumbnailUploaded = false;
    if (thumbnailPath && fs.existsSync(thumbnailPath)) {
      try {
        const thumbBuf = fs.readFileSync(thumbnailPath);
        const thumbRes = await safeFetch(
          fetchImpl,
          `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(uploaded.id)}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'image/png',
            },
            body: thumbBuf,
          },
          { timeoutMs: 20_000 },
        );
        thumbnailUploaded = thumbRes.ok;
      } catch {
        // Channel might not have custom thumbnails verified yet
      }
    }

    return {
      videoId: uploaded.id,
      url: `https://www.youtube.com/watch?v=${uploaded.id}`,
      privacyStatus: uploaded.status?.privacyStatus || safePrivacy,
      thumbnailUploaded,
    };
  }

  return {
    isConfigured,
    uploadVideo,
  };
}
