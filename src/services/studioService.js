const STOPWORDS = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'for', 'on', 'with', 'is', 'are', 'this', 'that', 'how', 'why', 'my', 'your']);
const FILLER_REGEX = /^(um+|uh+|ah+|er+|like|you know|so|basically|literally|right|okay)[.!?, ]*$/i;

function parseTimestampSec(ts) {
  const clean = String(ts || '').trim().replace(',', '.');
  const parts = clean.split(':').map(Number);
  if (parts.some(Number.isNaN)) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return null;
}

function formatTimecode(sec) {
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * YouTube Creator Studio utilities + Agency Lead Pipeline & Persona persistence.
 */
export function createStudioService(db) {
  const getSettingStmt = db.prepare(`SELECT value FROM app_settings WHERE key = ?`);
  const upsertSettingStmt = db.prepare(`
    INSERT INTO app_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);

  const insertLeadStmt = db.prepare(`
    INSERT INTO leads (name, business, contact, channel, offer, status, value_usd, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const listLeadsStmt = db.prepare(`
    SELECT id, name, business, contact, channel, offer, status, value_usd, notes, created_at
    FROM leads
    ORDER BY id DESC
  `);
  const updateLeadStatusStmt = db.prepare(`UPDATE leads SET status = ? WHERE id = ?`);
  const deleteLeadStmt = db.prepare(`DELETE FROM leads WHERE id = ?`);

  function getPersona() {
    const row = getSettingStmt.get('persona');
    if (row) {
      try {
        return JSON.parse(row.value);
      } catch {
        // fall through to default
      }
    }
    return {
      mode: 'personal',
      businessName: 'Apex Studio',
      services: 'AI Voice Receptionist, YouTube Packaging & Script Automation',
      bookingHours: 'Mon-Fri 9am-6pm',
      offerPrice: '$500 setup + $250/mo',
      youtubeNiche: 'AI tools & finance automation',
    };
  }

  function setPersona(updates = {}) {
    const current = getPersona();
    const next = {
      ...current,
      ...updates,
      mode: ['personal', 'youtube_producer', 'agency_receptionist'].includes(updates.mode)
        ? updates.mode
        : current.mode,
    };
    upsertSettingStmt.run('persona', JSON.stringify(next));
    return next;
  }

  function lintPackage({ title = '', thumbnailText = '' }) {
    const cleanTitle = String(title).trim();
    const cleanThumb = String(thumbnailText).trim();
    const issues = [];
    let score = 100;

    if (!cleanTitle) {
      issues.push('Title is required.');
      score -= 40;
    } else if (cleanTitle.length > 65) {
      issues.push(`Title is ${cleanTitle.length} chars; YouTube truncates past ~60 chars on mobile.`);
      score -= 20;
    }

    const thumbWords = cleanThumb ? cleanThumb.split(/\s+/).filter(Boolean) : [];
    if (thumbWords.length > 4) {
      issues.push(`Thumbnail text has ${thumbWords.length} words; keep it <= 4 words for instant legibility.`);
      score -= 20;
    }

    const titleTokens = new Set(
      cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOPWORDS.has(w)),
    );
    const thumbTokens = thumbWords
      .map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, ''))
      .filter((w) => w.length > 2 && !STOPWORDS.has(w));
    const overlap = thumbTokens.filter((w) => titleTokens.has(w));
    if (thumbTokens.length > 0 && overlap.length / thumbTokens.length >= 0.5) {
      issues.push(`Thumbnail repeats title words (${overlap.join(', ')}). Pair complementary angles instead.`);
      score -= 25;
    }

    return {
      score: Math.max(0, score),
      titleLength: cleanTitle.length,
      thumbWordCount: thumbWords.length,
      overlapWords: overlap,
      issues,
      passed: issues.length === 0,
    };
  }

  function validateChapters(chaptersText = '') {
    const lines = String(chaptersText)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const chapters = [];
    const issues = [];

    for (const line of lines) {
      const m = line.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+(.+)$/);
      if (!m) {
        issues.push(`Invalid line format: "${line}". Expected "MM:SS Chapter Title".`);
        continue;
      }
      const seconds = parseTimestampSec(m[1]);
      chapters.push({ timestamp: m[1], seconds, title: m[2].trim() });
    }

    if (chapters.length < 3) {
      issues.push('YouTube requires at least 3 chapters to render chapter markers.');
    }
    if (chapters[0] && chapters[0].seconds !== 0) {
      issues.push('First chapter must start at 00:00.');
    }
    for (let i = 1; i < chapters.length; i++) {
      const gap = chapters[i].seconds - chapters[i - 1].seconds;
      if (gap < 10) {
        issues.push(`Chapter "${chapters[i - 1].title}" is only ${gap}s long (YouTube requires >= 10s each).`);
      }
    }

    return { chapters, issues, valid: issues.length === 0 && chapters.length >= 3 };
  }

  function detectDeadAir(transcript = '', minGapSec = 1.5) {
    const blocks = String(transcript).trim().split(/\r?\n\r?\n/);
    const cues = [];

    for (const block of blocks) {
      const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const timeLine = lines.find((l) => l.includes('-->'));
      if (!timeLine) continue;
      const [startStr, endStr] = timeLine.split('-->').map((s) => s.trim().split(' ')[0]);
      const start = parseTimestampSec(startStr);
      const end = parseTimestampSec(endStr);
      if (start == null || end == null) continue;
      const text = lines.slice(lines.indexOf(timeLine) + 1).join(' ');
      cues.push({ start, end, text });
    }

    const cuts = [];
    let totalSavedSec = 0;

    for (let i = 0; i < cues.length; i++) {
      const cue = cues[i];
      if (FILLER_REGEX.test(cue.text)) {
        const dur = Math.max(0, cue.end - cue.start);
        totalSavedSec += dur;
        cuts.push({
          type: 'filler',
          start: formatTimecode(cue.start),
          end: formatTimecode(cue.end),
          durationSec: Number(dur.toFixed(2)),
          reason: `Filler cue: "${cue.text}"`,
        });
      }
      if (i > 0) {
        const gap = cue.start - cues[i - 1].end;
        if (gap >= minGapSec) {
          totalSavedSec += gap;
          cuts.push({
            type: 'dead_air',
            start: formatTimecode(cues[i - 1].end),
            end: formatTimecode(cue.start),
            durationSec: Number(gap.toFixed(2)),
            reason: `Silence / dead air (${gap.toFixed(1)}s)`,
          });
        }
      }
    }

    return {
      cueCount: cues.length,
      cuts,
      totalSavedSec: Number(totalSavedSec.toFixed(2)),
    };
  }

  function addLead({ name, business = '', contact = '', channel = 'cold-outreach', offer = 'AI Voice Receptionist', valueUsd = 500, notes = '' }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Lead name is required.');
    const now = new Date().toISOString();
    const val = Math.max(0, Number(valueUsd) || 0);
    const info = insertLeadStmt.run(cleanName, business, contact, channel, offer, 'new', val, notes, now);
    return {
      id: Number(info.lastInsertRowid),
      name: cleanName,
      business,
      contact,
      channel,
      offer,
      status: 'new',
      value_usd: val,
      notes,
      created_at: now,
    };
  }

  function listLeads() {
    return listLeadsStmt.all();
  }

  function updateLeadStatus(id, status) {
    const allowed = ['new', 'contacted', 'demo_booked', 'closed_won', 'lost'];
    if (!allowed.includes(status)) {
      throw new Error(`Invalid status. Use: ${allowed.join(', ')}`);
    }
    const info = updateLeadStatusStmt.run(status, Number(id));
    return { updated: info.changes > 0, id: Number(id), status };
  }

  function deleteLead(id) {
    const info = deleteLeadStmt.run(Number(id));
    return { deleted: info.changes > 0, id: Number(id) };
  }

  return {
    getPersona,
    setPersona,
    lintPackage,
    validateChapters,
    detectDeadAir,
    addLead,
    listLeads,
    updateLeadStatus,
    deleteLead,
  };
}
