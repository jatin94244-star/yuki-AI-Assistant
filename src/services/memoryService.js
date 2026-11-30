/**
 * Persistent long-term memory and conversation history service backed by SQLite.
 */
export function createMemoryService(db) {
  const insertMemoryStmt = db.prepare(`
    INSERT INTO memories (category, content, importance, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const updateMemoryStmt = db.prepare(`
    UPDATE memories SET content = ?, importance = ?, updated_at = ? WHERE id = ?
  `);
  const listMemoriesStmt = db.prepare(`
    SELECT id, category, content, importance, created_at, updated_at
    FROM memories
    ORDER BY importance DESC, updated_at DESC
    LIMIT ?
  `);
  const findSimilarStmt = db.prepare(`
    SELECT id, category, content, importance
    FROM memories
    WHERE LOWER(content) = LOWER(?)
    LIMIT 1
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
  const clearMessagesStmt = db.prepare(`DELETE FROM messages WHERE session_id = ?`);

  function remember({ content, category = 'general', importance = 3 }) {
    const trimmed = String(content || '').trim();
    if (!trimmed) {
      throw new Error('Memory content cannot be empty.');
    }
    const clampedImportance = Math.min(5, Math.max(1, Number(importance) || 3));
    const now = new Date().toISOString();

    const existing = findSimilarStmt.get(trimmed);
    if (existing) {
      updateMemoryStmt.run(trimmed, Math.max(existing.importance, clampedImportance), now, existing.id);
      return {
        id: existing.id,
        category: existing.category,
        content: trimmed,
        importance: Math.max(existing.importance, clampedImportance),
        updated: true,
      };
    }

    const result = insertMemoryStmt.run(category, trimmed, clampedImportance, now, now);
    return {
      id: Number(result.lastInsertRowid),
      category,
      content: trimmed,
      importance: clampedImportance,
      updated: false,
    };
  }

  function recall({ query = '', category = '', limit = 15 } = {}) {
    const all = listMemoriesStmt.all(200);
    const terms = String(query || '')
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 1);

    let filtered = all;
    if (category) {
      filtered = filtered.filter((m) => m.category.toLowerCase() === category.toLowerCase());
    }
    if (terms.length > 0) {
      filtered = filtered
        .map((m) => {
          const hay = `${m.category} ${m.content}`.toLowerCase();
          const hits = terms.reduce((acc, term) => acc + (hay.includes(term) ? 1 : 0), 0);
          return { ...m, score: hits * 10 + m.importance };
        })
        .filter((m) => m.score > m.importance)
        .sort((a, b) => b.score - a.score);
    }

    return filtered.slice(0, limit);
  }

  function listAll(limit = 50) {
    return listMemoriesStmt.all(limit);
  }

  function forget(id) {
    const info = deleteMemoryStmt.run(Number(id));
    return { deleted: info.changes > 0, id: Number(id) };
  }

  function addMessage({ sessionId = 'default', role, content, toolCalls = null }) {
    const now = new Date().toISOString();
    const json = toolCalls ? JSON.stringify(toolCalls) : null;
    const info = insertMessageStmt.run(sessionId, role, String(content || ''), json, now);
    return { id: Number(info.lastInsertRowid), sessionId, role, content, created_at: now };
  }

  function getRecentMessages(sessionId = 'default', limit = 20) {
    return getMessagesStmt
      .all(sessionId, limit)
      .reverse()
      .map((row) => ({
        ...row,
        toolCalls: row.tool_calls_json ? JSON.parse(row.tool_calls_json) : null,
      }));
  }

  function clearMessages(sessionId = 'default') {
    const info = clearMessagesStmt.run(sessionId);
    return { cleared: info.changes };
  }

  return {
    remember,
    recall,
    listAll,
    forget,
    addMessage,
    getRecentMessages,
    clearMessages,
  };
}
