import {stat} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';

function toIso(val, fallback = '') {
  if (typeof val === 'number' && Number.isFinite(val)) {
    const ms = val > 1e11 ? val : val > 1e8 ? val * 1000 : NaN;
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    const s = val.trim();
    if (/^\d+$/.test(s)) return toIso(Number(s), fallback);
    const parsed = Date.parse(s);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return fallback;
}

async function dbStamp(path) {
  const main = await stat(path);
  let modified = main.mtimeMs;
  let walStamp = '';
  try {
    const wal = await stat(`${path}-wal`);
    if (wal.mtimeMs > modified) modified = wal.mtimeMs;
    walStamp = `:${wal.size}:${wal.mtimeMs}`;
  } catch { /* no wal file */ }
  return {modified, stamp: `${main.size}:${main.mtimeMs}${walStamp}`};
}

function safeJson(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function normalizeTextValue(value) {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    return value
      .map(item => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && ['text', 'input_text', 'output_text'].includes(item.type || 'text')) {
          return typeof item.text === 'string' ? item.text : '';
        }
        return '';
      })
      .filter(Boolean)
      .join('\n')
      .trim();
  }
  return '';
}

function finalizeRecords(channelId, threadId, title, createdAt, path, rawRecords) {
  if (!rawRecords.length) return null;
  const ids = new Set();
  const records = rawRecords.map((r, seq) => {
    let rid = r.id || `row:${seq}`;
    if (ids.has(rid)) rid = `${rid}:${seq}`;
    ids.add(rid);
    return {
      id: rid,
      seq,
      role: r.role,
      text: r.text,
      ts: r.ts || createdAt || '',
      sourceRef: r.sourceRef || `${path}#${rid}`
    };
  });
  const firstUser = records.find(r => r.role === 'user')?.text.slice(0, 80);
  const firstAny = records[0]?.text.slice(0, 80);
  return {
    meta: {
      channelId,
      threadId,
      title: (typeof title === 'string' && title.trim()) || firstUser || firstAny || '未命名会话',
      createdAt: createdAt || records[0].ts || '',
      lastActiveAt: records.at(-1).ts || createdAt || '',
      sourcePath: path
    },
    records
  };
}

function cursorBubbleRole(b) {
  if (!b || typeof b !== 'object') return null;
  if (b.type === 1 || b.type === 'user' || b.role === 'user') return 'user';
  if (b.type === 2 || b.type === 'ai' || b.type === 'assistant' || b.role === 'assistant') return 'assistant';
  return null;
}

function cursorBubbleText(b) {
  if (!b || typeof b !== 'object') return '';
  if (typeof b.text === 'string' && b.text.trim()) return b.text.trim();
  if (typeof b.rawText === 'string' && b.rawText.trim()) return b.rawText.trim();
  return normalizeTextValue(b.content);
}

export async function readCursorDatabase(path, overrideTitle) {
  const {modified, stamp} = await dbStamp(path);
  const db = new DatabaseSync(path, {readOnly: true});
  try {
    const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='cursorDiskKV'").get();
    if (!hasTable) return {conversation: null, conversations: [], stamp, modified, version: stamp};

    const composerRows = db.prepare("SELECT key, value FROM cursorDiskKV WHERE key LIKE 'composerData:%'").all();
    const bubbleRows = db.prepare("SELECT key, value FROM cursorDiskKV WHERE key LIKE 'bubbleId:%'").all();

    const bubblesByComposer = new Map();
    for (const row of bubbleRows) {
      const rest = String(row.key || '').slice('bubbleId:'.length);
      const sep = rest.indexOf(':');
      if (sep <= 0) continue;
      const cid = rest.slice(0, sep);
      const bid = rest.slice(sep + 1);
      const parsed = safeJson(row.value);
      if (!parsed || typeof parsed !== 'object') continue;
      let map = bubblesByComposer.get(cid);
      if (!map) { map = new Map(); bubblesByComposer.set(cid, map); }
      map.set(bid, {bid, data: parsed});
    }

    const conversations = [];
    for (const row of composerRows) {
      const data = safeJson(row.value);
      if (!data || typeof data !== 'object') continue;
      if (data.isAgenticSubagent || data.parentComposerId) continue;
      const composerId = String(data.composerId || String(row.key || '').slice('composerData:'.length)).trim();
      if (!composerId) continue;
      const createdAt = toIso(data.createdAt ?? data.lastUpdatedAt);
      const bubbleMap = bubblesByComposer.get(composerId);

      let ordered = [];
      if (Array.isArray(data.fullConversationHeadersOnly) && data.fullConversationHeadersOnly.length && bubbleMap) {
        for (const header of data.fullConversationHeadersOnly) {
          const hit = header?.bubbleId ? bubbleMap.get(String(header.bubbleId)) : null;
          if (hit) ordered.push(hit);
        }
      } else if (Array.isArray(data.conversation) && data.conversation.length) {
        ordered = data.conversation.map((item, idx) => ({bid: String(item?.bubbleId || item?.id || idx), data: item}));
      } else if (bubbleMap) {
        ordered = [...bubbleMap.values()].sort((a, b) => {
          const ta = toIso(a.data.createdAt ?? a.data.timestamp), tb = toIso(b.data.createdAt ?? b.data.timestamp);
          return ta !== tb ? ta.localeCompare(tb) : a.bid.localeCompare(b.bid);
        });
      }

      const rawRecords = [];
      for (const item of ordered) {
        const b = item.data;
        const role = cursorBubbleRole(b);
        const text = cursorBubbleText(b);
        if (!role || !text) continue;
        const ts = toIso(b.createdAt ?? b.timestamp, toIso(data.lastUpdatedAt, createdAt));
        rawRecords.push({id: item.bid, role, text, ts, sourceRef: `${path}#${composerId}:${item.bid}`});
      }

      const conv = finalizeRecords('cursor', composerId, overrideTitle || data.name, createdAt, path, rawRecords);
      if (conv) conversations.push(conv);
    }

    return {conversation: conversations[0] || null, conversations, stamp, modified, version: stamp};
  } finally {
    db.close();
  }
}

function tableColumns(db, table) {
  return new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(r => r.name));
}

function openCodePartsText(partList, msgData) {
  if (partList && partList.length) {
    const pieces = [];
    for (const p of partList) {
      if (!p || typeof p !== 'object') continue;
      if (p.synthetic || p.ignored) continue;
      if (p.type === 'text' && typeof p.text === 'string' && p.text.trim()) {
        pieces.push(p.text.trim());
      }
    }
    if (pieces.length) return pieces.join('\n\n');
  }
  if (msgData && typeof msgData === 'object') {
    return normalizeTextValue(msgData.text ?? msgData.content);
  }
  return '';
}

export async function readOpenCodeDatabase(path, overrideTitle) {
  const {modified, stamp} = await dbStamp(path);
  const db = new DatabaseSync(path, {readOnly: true});
  try {
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name));
    const byThread = new Map();

    if (tables.has('session') && tables.has('message')) {
      const sCols = tableColumns(db, 'session');
      const sessions = db.prepare('SELECT * FROM session').all();
      const mCols = tableColumns(db, 'message');
      const orderCol = mCols.has('time_created') ? 'time_created ASC, rowid ASC' : 'rowid ASC';
      const msgsBySession = new Map();
      for (const m of db.prepare(`SELECT * FROM message ORDER BY ${orderCol}`).all()) {
        const list = msgsBySession.get(m.session_id) || [];
        list.push(m);
        msgsBySession.set(m.session_id, list);
      }

      const partsByMsg = new Map();
      if (tables.has('part')) {
        for (const p of db.prepare('SELECT message_id, data FROM part ORDER BY rowid ASC').all()) {
          const parsed = safeJson(p.data);
          if (!parsed) continue;
          const list = partsByMsg.get(p.message_id) || [];
          list.push(parsed);
          partsByMsg.set(p.message_id, list);
        }
      }

      for (const s of sessions) {
        if (!s?.id) continue;
        if (sCols.has('parent_id') && s.parent_id) continue;
        const createdAt = toIso(sCols.has('time_created') ? s.time_created : '');
        const fallbackTs = toIso(sCols.has('time_updated') ? s.time_updated : '', createdAt);
        const rawRecords = [];
        for (const m of msgsBySession.get(s.id) || []) {
          const msgData = safeJson(m.data);
          const role = msgData?.role || m.role || m.type;
          if (!['user', 'assistant'].includes(role)) continue;
          const text = openCodePartsText(partsByMsg.get(m.id), msgData);
          if (!text) continue;
          const ts = toIso(m.time_created ?? msgData?.time?.created ?? msgData?.createdAt, fallbackTs);
          rawRecords.push({id: String(m.id), role, text, ts, sourceRef: `${path}#${s.id}:${m.id}`});
        }
        const conv = finalizeRecords('opencode', String(s.id), overrideTitle || s.title, createdAt, path, rawRecords);
        if (conv) byThread.set(conv.meta.threadId, conv);
      }
    }

    if (tables.has('session_v2') && tables.has('session_message')) {
      const sCols = tableColumns(db, 'session_v2');
      const mCols = tableColumns(db, 'session_message');
      const sessions = db.prepare('SELECT * FROM session_v2').all();
      const orderCol = mCols.has('seq') ? 'seq ASC, rowid ASC' : 'rowid ASC';
      const msgsBySession = new Map();
      for (const m of db.prepare(`SELECT * FROM session_message ORDER BY ${orderCol}`).all()) {
        const list = msgsBySession.get(m.session_id) || [];
        list.push(m);
        msgsBySession.set(m.session_id, list);
      }

      const partsByMsg = new Map();
      if (tables.has('session_part')) {
        for (const p of db.prepare('SELECT message_id, data FROM session_part ORDER BY rowid ASC').all()) {
          const parsed = safeJson(p.data);
          if (!parsed) continue;
          const list = partsByMsg.get(p.message_id) || [];
          list.push(parsed);
          partsByMsg.set(p.message_id, list);
        }
      }

      for (const s of sessions) {
        if (!s?.id) continue;
        if (sCols.has('parent_id') && s.parent_id) continue;
        const createdAt = toIso(s.time_created ?? s.created_at ?? '');
        const fallbackTs = toIso(s.time_updated ?? s.updated_at ?? '', createdAt);
        const rawRecords = [];
        for (const m of msgsBySession.get(s.id) || []) {
          const msgData = safeJson(m.data);
          const role = msgData?.role || m.type;
          if (!['user', 'assistant'].includes(role)) continue;
          const text = openCodePartsText(partsByMsg.get(m.id), msgData);
          if (!text) continue;
          const ts = toIso(m.time_created ?? m.created_at ?? msgData?.time?.created ?? msgData?.createdAt, fallbackTs);
          rawRecords.push({id: String(m.id), role, text, ts, sourceRef: `${path}#${s.id}:${m.id}`});
        }
        const conv = finalizeRecords('opencode', String(s.id), overrideTitle || s.title, createdAt, path, rawRecords);
        if (conv) byThread.set(conv.meta.threadId, conv);
      }
    }

    const conversations = [...byThread.values()];
    return {conversation: conversations[0] || null, conversations, stamp, modified, version: stamp};
  } finally {
    db.close();
  }
}
