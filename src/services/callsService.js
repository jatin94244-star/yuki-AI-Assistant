import { safeFetch } from '../utils/security.js';

function escapeXml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/**
 * Contacts and outbound voice calling service.
 * Places live calls via Twilio REST API when configured, and falls back
 * to a local simulated call log + tel: dialer URI otherwise.
 */
export function createCallsService(db, { fetchImpl = fetch, getConfig = () => process.env } = {}) {
  const upsertContactStmt = db.prepare(`
    INSERT INTO contacts (name, phone, notes, created_at)
    VALUES (?, ?, ?, ?)
  `);
  const updateContactStmt = db.prepare(`
    UPDATE contacts SET phone = ?, notes = ? WHERE id = ?
  `);
  const findContactStmt = db.prepare(`
    SELECT id, name, phone, notes, created_at
    FROM contacts
    WHERE LOWER(name) LIKE LOWER(?)
    ORDER BY id DESC
    LIMIT 1
  `);
  const listContactsStmt = db.prepare(`
    SELECT id, name, phone, notes, created_at FROM contacts ORDER BY name ASC
  `);
  const insertCallStmt = db.prepare(`
    INSERT INTO call_logs (contact_name, phone, message, provider, status, external_sid, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const listCallsStmt = db.prepare(`
    SELECT id, contact_name, phone, message, provider, status, external_sid, created_at
    FROM call_logs
    ORDER BY id DESC
    LIMIT ?
  `);

  function isTwilioConfigured() {
    const cfg = getConfig();
    return Boolean(cfg.TWILIO_ACCOUNT_SID && cfg.TWILIO_AUTH_TOKEN && cfg.TWILIO_PHONE_NUMBER);
  }

  function saveContact({ name, phone, notes = '' }) {
    const cleanName = String(name || '').trim();
    const cleanPhone = String(phone || '').trim();
    if (!cleanName || !cleanPhone) {
      throw new Error('Contact name and phone number are required.');
    }
    const existing = findContactStmt.get(cleanName);
    if (existing) {
      updateContactStmt.run(cleanPhone, notes, existing.id);
      return { id: existing.id, name: existing.name, phone: cleanPhone, notes, updated: true };
    }
    const now = new Date().toISOString();
    const info = upsertContactStmt.run(cleanName, cleanPhone, notes, now);
    return { id: Number(info.lastInsertRowid), name: cleanName, phone: cleanPhone, notes, updated: false };
  }

  function listContacts() {
    return listContactsStmt.all();
  }

  function resolveRecipient(recipient) {
    const raw = String(recipient || '').trim();
    if (!raw) throw new Error('Recipient name or phone number is required.');

    // Check if it looks like a phone number
    const digits = raw.replace(/[\s().-]/g, '');
    if (/^\+?\d{7,15}$/.test(digits)) {
      return { contactName: '', phone: digits };
    }

    const match = findContactStmt.get(`%${raw}%`);
    if (match) {
      return { contactName: match.name, phone: match.phone };
    }
    return null;
  }

  async function placeCall({ recipient, message = 'Hello, this is Yuki calling on behalf of my operator.' }) {
    const resolved = resolveRecipient(recipient);
    if (!resolved) {
      throw new Error(`No contact found matching "${recipient}". Save the contact or provide a phone number.`);
    }

    const now = new Date().toISOString();
    const cfg = getConfig();
    let provider = 'local-dialer';
    let status = 'simulated';
    let externalSid = '';

    if (isTwilioConfigured()) {
      const sid = cfg.TWILIO_ACCOUNT_SID;
      const token = cfg.TWILIO_AUTH_TOKEN;
      const from = cfg.TWILIO_PHONE_NUMBER;
      const twiml = `<Response><Say voice="Polly.Joanna">${escapeXml(message)}</Say></Response>`;

      const body = new URLSearchParams({
        To: resolved.phone,
        From: from,
        Twiml: twiml,
      });

      const authHeader = 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64');
      const res = await safeFetch(
        fetchImpl,
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls.json`,
        {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
        },
        { timeoutMs: 15_000 },
      );

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.message || `Twilio call failed (${res.status}).`);
      }

      provider = 'twilio';
      status = json.status || 'queued';
      externalSid = json.sid || '';
    }

    const info = insertCallStmt.run(
      resolved.contactName,
      resolved.phone,
      message,
      provider,
      status,
      externalSid,
      now,
    );

    return {
      id: Number(info.lastInsertRowid),
      contact_name: resolved.contactName,
      phone: resolved.phone,
      message,
      provider,
      status,
      external_sid: externalSid,
      telUri: `tel:${resolved.phone}`,
      created_at: now,
    };
  }

  function listCallLogs(limit = 20) {
    return listCallsStmt.all(limit);
  }

  return {
    isTwilioConfigured,
    saveContact,
    listContacts,
    placeCall,
    listCallLogs,
  };
}
