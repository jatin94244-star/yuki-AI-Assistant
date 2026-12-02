const VALID_MEMORY_TYPES = new Set(['working', 'episodic', 'semantic', 'preference', 'task']);

function inferMemoryType(category = 'general', explicitType = '') {
  if (explicitType && VALID_MEMORY_TYPES.has(explicitType)) return explicitType;
  const cat = String(category || '').toLowerCase();
  if (cat === 'preference') return 'preference';
  if (cat === 'task' || cat === 'work') return 'task';
  if (cat === 'episodic' || cat === 'event') return 'episodic';
  if (cat === 'working') return 'working';
  return 'semantic';
}

function buildFtsMatchQuery(rawQuery) {
  const tokens = String(rawQuery || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .slice(0, 8);
  if (!tokens.length) return '';
  return tokens.map((t) => `"${t}"`).join(' OR ');
}

function extractContradictionPrefix(content) {
  const s = String(content || '').trim().toLowerCase();
  const patterns = [
    /^(my name is)\s+/i,
    /^(i live in)\s+/i,
    /^(my favorite [a-z0-9 ]{2,24} is)\s+/i,
    /^(user prefers|operator prefers|i prefer)\s+/i,
    /^(my timezone is)\s+/i,
  ];
  for (const rx of patterns) {
    const m = s.match(rx);
    if (m) return m[1];
  }
  return '';
}

/**
 * Persistent memory (FTS5-indexed, typed, provenance & confidence tracked)
 * and bounded conversation history + summarization service backed by SQLite.
 */
export function createMemoryService(db) {
  const insertMemoryStmt = db.prepare(`
    INSERT INTO memories (category, content, importance, memory_type, source, confidence, superseded_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)
  `);
  const updateMemoryStmt = db.prepare(`
    UPDATE memories
    SET content = ?, importance = ?, memory_type = ?, source = ?, confidence = ?, superseded_by = NULL, updated_at = ?
    WHERE id = ?
  `);
  const supersedeStmt = db.prepare(`UPDATE memories SET superseded_by = ?, updated_at = ? WHERE id = ?`);
  const getByIdStmt = db.prepare(`
    SELECT id, category, content, importance, memory_type, source, confidence, superseded_by, created_at, updated_at
    FROM memories WHERE id = ?
  `);
  const listActiveMemoriesStmt = db.prepare(`
    SELECT id, category, content, importance, memory_type, source, confidence, created_at, updated_at
    FROM memories
    WHERE superseded_by IS NULL
    ORDER BY importance DESC, confidence DESC, updated_at DESC
    LIMIT ?
  `);
  const ftsRecallStmt = db.prepare(`
    SELECT m.id, m.category, m.content, m.importance, m.memory_type, m.source, m.confidence, m.created_at, m.updated_at,
           bm25(memories_fts) AS rank_score
    FROM memories_fts f
    JOIN memories m ON m.id = f.rowid
    WHERE memories_fts MATCH ? AND m.superseded_by IS NULL
    ORDER BY rank_score ASC, m.importance DESC, m.confidence DESC
    LIMIT ?
  `);
  const findSimilarStmt = db.prepare(`
    SELECT id, category, content, importance, memory_type, confidence
    FROM memories
    WHERE LOWER(content) = LOWER(?) AND superseded_by IS NULL
    LIMIT 1
  `);
  const findByPrefixStmt = db.prepare(`
    SELECT id, content FROM memories
    WHERE LOWER(content) LIKE LOWER(?) AND superseded_by IS NULL
  `);
  const deleteMemoryStmt = db.prepare(`DELETE FROM memories WHERE id = ?`);

  const insertMessageStmt = db.prepare(`
    INSERT INTO messages (session_id, role, content, tool_calls_json, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const getMessagesStmt = db.prepare(`
    SELECT id, session_id, role, content, tool_calls_json, created_at
    FROM messages
    WHERE session_id = ?
    ORDER BY id DESC
    LIMIT ?
  `);
  const countMessagesStmt = db.prepare(`SELECT COUNT(*) AS cnt FROM messages WHERE session_id = ?`);
  const getOlderMessagesStmt = db.prepare(`
    SELECT id, role, content FROM messages
    WHERE session_id = ? AND id > ?
    ORDER BY id ASC
  `);
  const getSummaryStmt = db.prepare(`SELECT session_id, summary, up_to_message_id, updated_at FROM conversation_summaries WHERE session_id = ?`);
  const upsertSummaryStmt = db.prepare(`
    INSERT INTO conversation_summaries (session_id, summary, up_to_message_id, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      summary = excluded.summary,
      up_to_message_id = excluded.up_to_message_id,
      updated_at = excluded.updated_at
  `);
  const clearMessagesStmt = db.prepare(`DELETE FROM messages WHERE session_id = ?`);
  const clearSummaryStmt = db.prepare(`DELETE FROM conversation_summaries WHERE session_id = ?`);

  function safeParseJson(raw, fallback = null) {
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function remember({
    content,
    category = 'general',
    importance = 3,
    memoryType = '',
    source = 'user',
    confidence = 0.85,
  }) {
    const trimmed = String(content || '').trim();
    if (!trimmed) {
      throw new Error('Memory content cannot be empty.');
    }
    const clampedImportance = Math.min(5, Math.max(1, Number(importance) || 3));
    const clampedConf = Math.min(1, Math.max(0.1, Number(confidence) || 0.85));
    const resolvedType = inferMemoryType(category, memoryType);
    const cleanSource = String(source || 'user').slice(0, 32);
    const now = new Date().toISOString();

    const existing = findSimilarStmt.get(trimmed);
    if (existing) {
      const nextImp = Math.max(existing.importance, clampedImportance);
      const nextConf = Math.max(existing.confidence || 0.85, clampedConf);
      updateMemoryStmt.run(trimmed, nextImp, resolvedType, cleanSource, nextConf, now, existing.id);
      return {
        id: existing.id,
        category: existing.category,
        content: trimmed,
        importance: nextImp,
        memory_type: resolvedType,
        source: cleanSource,
        confidence: nextConf,
        updated: true,
      };
    }

    const conflictPrefix = extractContradictionPrefix(trimmed);
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = insertMemoryStmt.run(
        category,
        trimmed,
        clampedImportance,
        resolvedType,
        cleanSource,
        clampedConf,
        now,
        now,
      );
      const newId = Number(result.lastInsertRowid);

      let supersededCount = 0;
      if (conflictPrefix) {
        const priorRows = findByPrefixStmt.all(`${conflictPrefix}%`);
        for (const prior of priorRows) {
          if (prior.id !== newId) {
            supersedeStmt.run(newId, now, prior.id);
            supersededCount += 1;
          }
        }
      }

      db.exec('COMMIT');
      return {
        id: newId,
        category,
        content: trimmed,
        importance: clampedImportance,
        memory_type: resolvedType,
        source: cleanSource,
        confidence: clampedConf,
        supersededCount,
        updated: false,
      };
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure
      }
      throw err;
    }
  }

  function correctMemory({ id, newContent, category, importance = 4, confidence = 0.95 }) {
    const numId = Number(id);
    const existing = getByIdStmt.get(numId);
    if (!existing) throw new Error(`Memory #${id} not found.`);
    const clean = String(newContent || '').trim();
    if (!clean) throw new Error('Corrected memory content cannot be empty.');

    const now = new Date().toISOString();
    const resolvedCat = category || existing.category;
    const resolvedType = existing.memory_type || inferMemoryType(resolvedCat);
    const clampedImp = Math.min(5, Math.max(1, Number(importance) || existing.importance));
    const clampedConf = Math.min(1, Math.max(0.1, Number(confidence) || 0.95));

    db.exec('BEGIN IMMEDIATE');
    try {
      const info = insertMemoryStmt.run(
        resolvedCat,
        clean,
        clampedImp,
        resolvedType,
        'correction',
        clampedConf,
        now,
        now,
      );
      const newId = Number(info.lastInsertRowid);
      supersedeStmt.run(newId, now, numId);
      db.exec('COMMIT');
      return {
        replacedId: numId,
        id: newId,
        category: resolvedCat,
        content: clean,
        importance: clampedImp,
        memory_type: resolvedType,
        source: 'correction',
        confidence: clampedConf,
      };
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure
      }
      throw err;
    }
  }

  function recall({ query = '', category = '', memoryType = '', limit = 15 } = {}) {
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 15));
    const matchExpr = buildFtsMatchQuery(query);
    let rows = [];

    if (matchExpr) {
      try {
        rows = ftsRecallStmt.all(matchExpr, safeLimit * 3);
      } catch {
        rows = [];
      }
    }

    if (rows.length === 0) {
      rows = listActiveMemoriesStmt.all(200);
      const terms = String(query || '')
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length > 1);
      if (terms.length > 0) {
        rows = rows
          .map((m) => {
            const hay = `${m.category} ${m.content}`.toLowerCase();
            const hits = terms.reduce((acc, term) => acc + (hay.includes(term) ? 1 : 0), 0);
            return { ...m, score: hits * 10 + m.importance };
          })
          .filter((m) => m.score > m.importance)
          .sort((a, b) => b.score - a.score);
      }
    }

    if (category) {
      rows = rows.filter((m) => String(m.category).toLowerCase() === category.toLowerCase());
    }
    if (memoryType) {
      rows = rows.filter((m) => String(m.memory_type).toLowerCase() === memoryType.toLowerCase());
    }

    return rows.slice(0, safeLimit);
  }

  function listAll(limit = 50) {
    return listActiveMemoriesStmt.all(Math.min(200, Math.max(1, Number(limit) || 50)));
  }

  function forget(id) {
    const info = deleteMemoryStmt.run(Number(id));
    return { deleted: info.changes > 0, id: Number(id) };
  }

  function summarizeHistoryIfNeeded(sessionId = 'default') {
    const cntRow = countMessagesStmt.get(sessionId);
    const total = Number(cntRow?.cnt || 0);
    if (total <= 24) return getSummaryStmt.get(sessionId)?.summary || '';

    const recentWindow = getMessagesStmt.all(sessionId, 14);
    const oldestKeptId = recentWindow.length ? recentWindow[recentWindow.length - 1].id : 0;
    const prevSummary = getSummaryStmt.get(sessionId);
    const upToId = Number(prevSummary?.up_to_message_id || 0);

    const toFold = getOlderMessagesStmt
      .all(sessionId, upToId)
      .filter((m) => m.id < oldestKeptId);
    if (!toFold.length) return prevSummary?.summary || '';

    const snippets = toFold.slice(-16).map((m) => `${m.role === 'user' ? 'User' : 'Yuki'}: ${String(m.content || '').slice(0, 120)}`);
    const merged = [prevSummary?.summary || '', ...snippets].filter(Boolean).join('\n').slice(-1800);
    upsertSummaryStmt.run(sessionId, merged, toFold[toFold.length - 1].id, new Date().toISOString());
    return merged;
  }

  function getConversationSummary(sessionId = 'default') {
    return getSummaryStmt.get(sessionId)?.summary || '';
  }

  function addMessage({ sessionId = 'default', role, content, toolCalls = null }) {
    const now = new Date().toISOString();
    const json = toolCalls ? JSON.stringify(toolCalls) : null;
    const info = insertMessageStmt.run(sessionId, role, String(content || ''), json, now);
    summarizeHistoryIfNeeded(sessionId);
    return { id: Number(info.lastInsertRowid), sessionId, role, content, created_at: now };
  }

  function getRecentMessages(sessionId = 'default', limit = 20) {
    return getMessagesStmt
      .all(sessionId, limit)
      .reverse()
      .map((row) => ({
        ...row,
        toolCalls: safeParseJson(row.tool_calls_json, null),
      }));
  }

  function clearMessages(sessionId = 'default') {
    const info = clearMessagesStmt.run(sessionId);
    clearSummaryStmt.run(sessionId);
    return { cleared: info.changes };
  }

  return {
    remember,
    correctMemory,
    recall,
    listAll,
    forget,
    addMessage,
    getRecentMessages,
    getConversationSummary,
    summarizeHistoryIfNeeded,
    clearMessages,
  };
}
