import { safeFetch } from '../utils/security.js';

/**
 * Calendar service backed by local SQLite storage with optional Google Calendar OAuth sync.
 */
export function createCalendarService(db, { fetchImpl = fetch, getConfig = () => process.env } = {}) {
  let cachedToken = null;
  let tokenExpiresAt = 0;

  const insertStmt = db.prepare(`
    INSERT INTO calendar_events (title, description, start_time, end_time, location, external_id, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const listAllStmt = db.prepare(`
    SELECT id, title, description, start_time, end_time, location, external_id, source, created_at
    FROM calendar_events
    ORDER BY start_time ASC
  `);
  const deleteStmt = db.prepare(`DELETE FROM calendar_events WHERE id = ?`);

  function isGoogleConfigured() {
    const cfg = getConfig();
    return Boolean(cfg.GOOGLE_CLIENT_ID && cfg.GOOGLE_CLIENT_SECRET && cfg.GOOGLE_REFRESH_TOKEN);
  }

  async function getGoogleAccessToken() {
    if (cachedToken && Date.now() < tokenExpiresAt - 30_000) {
      return cachedToken;
    }
    const cfg = getConfig();
    const params = new URLSearchParams({
      client_id: cfg.GOOGLE_CLIENT_ID,
      client_secret: cfg.GOOGLE_CLIENT_SECRET,
      refresh_token: cfg.GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    });
    const res = await safeFetch(
      fetchImpl,
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      },
      { timeoutMs: 12_000 },
    );
    if (!res.ok) {
      throw new Error(`Google OAuth token refresh failed (${res.status}).`);
    }
    const data = await res.json();
    cachedToken = data.access_token;
    tokenExpiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
    return cachedToken;
  }

  async function listEvents({ from = '', to = '', limit = 25 } = {}) {
    let events = listAllStmt.all().map((row) => ({ ...row }));

    if (isGoogleConfigured()) {
      try {
        const token = await getGoogleAccessToken();
        const calId = encodeURIComponent(getConfig().GOOGLE_CALENDAR_ID || 'primary');
        const qs = new URLSearchParams({
          singleEvents: 'true',
          orderBy: 'startTime',
          maxResults: String(limit),
          timeMin: from || new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
        });
        if (to) qs.set('timeMax', to);

        const res = await safeFetch(
          fetchImpl,
          `https://www.googleapis.com/calendar/v3/calendars/${calId}/events?${qs}`,
          { headers: { Authorization: `Bearer ${token}` } },
          { timeoutMs: 12_000 },
        );
        if (res.ok) {
          const json = await res.json();
          const googleEvents = (json.items || []).map((item) => ({
            id: `gcal:${item.id}`,
            title: item.summary || 'Untitled event',
            description: item.description || '',
            start_time: item.start?.dateTime || item.start?.date || '',
            end_time: item.end?.dateTime || item.end?.date || '',
            location: item.location || '',
            external_id: item.id,
            source: 'google',
          }));
          events = [...events, ...googleEvents];
        }
      } catch (err) {
        // Keep local calendar operational if Google network/auth fails
        console.warn('[Calendar] Google Calendar fetch warning:', err.message);
      }
    }

    if (from) {
      const fromTs = Date.parse(from);
      if (!Number.isNaN(fromTs)) {
        events = events.filter((ev) => Date.parse(ev.start_time) >= fromTs);
      }
    }
    if (to) {
      const toTs = Date.parse(to);
      if (!Number.isNaN(toTs)) {
        events = events.filter((ev) => Date.parse(ev.start_time) <= toTs);
      }
    }

    events.sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time));
    return {
      provider: isGoogleConfigured() ? 'google+local' : 'local',
      events: events.slice(0, limit),
    };
  }

  async function createEvent({ title, startTime, endTime = '', description = '', location = '' }) {
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) throw new Error('Event title is required.');
    if (!startTime) throw new Error('Event startTime (ISO 8601) is required.');

    const parsedStart = new Date(startTime);
    if (Number.isNaN(parsedStart.getTime())) {
      throw new Error(`Invalid startTime "${startTime}". Use ISO 8601 format.`);
    }
    const isoStart = parsedStart.toISOString();
    let isoEnd = new Date(parsedStart.getTime() + 60 * 60 * 1000).toISOString();
    if (endTime) {
      const parsedEnd = new Date(endTime);
      if (Number.isNaN(parsedEnd.getTime())) {
        throw new Error(`Invalid endTime "${endTime}". Use ISO 8601 format.`);
      }
      if (parsedEnd.getTime() < parsedStart.getTime()) {
        throw new Error('Event endTime cannot be earlier than startTime.');
      }
      isoEnd = parsedEnd.toISOString();
    }

    let externalId = '';
    let source = 'local';

    if (isGoogleConfigured()) {
      try {
        const token = await getGoogleAccessToken();
        const calId = encodeURIComponent(getConfig().GOOGLE_CALENDAR_ID || 'primary');
        const res = await safeFetch(
          fetchImpl,
          `https://www.googleapis.com/calendar/v3/calendars/${calId}/events`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              summary: cleanTitle,
              description,
              location,
              start: { dateTime: isoStart },
              end: { dateTime: isoEnd },
            }),
          },
          { timeoutMs: 12_000 },
        );
        if (res.ok) {
          const created = await res.json();
          externalId = created.id || '';
          source = 'google+local';
        }
      } catch (err) {
        console.warn('[Calendar] Google Calendar create warning:', err.message);
      }
    }

    const now = new Date().toISOString();
    const info = insertStmt.run(cleanTitle, description, isoStart, isoEnd, location, externalId, source, now);
    return {
      id: Number(info.lastInsertRowid),
      title: cleanTitle,
      description,
      start_time: isoStart,
      end_time: isoEnd,
      location,
      external_id: externalId,
      source,
    };
  }

  function deleteEvent(id) {
    const info = deleteStmt.run(Number(id));
    return { deleted: info.changes > 0, id: Number(id) };
  }

  return {
    isGoogleConfigured,
    listEvents,
    createEvent,
    deleteEvent,
  };
}
