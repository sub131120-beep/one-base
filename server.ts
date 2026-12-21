import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { runOnebaseAi, type AiToolMode } from './server/gemini.ts';
import {
  ensureWallet,
  getStore,
  grantPoints,
  hashSecret,
  logAudit,
  logSecurityEvent,
  saveStore,
  verifySecret,
} from './server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface AdminSession {
  uid: string;
  email: string;
  role: 'superadmin' | 'admin';
  issuedAt: number;
  expiresAt: number;
}

function signToken(payload: AdminSession): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): AdminSession | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as AdminSession;
    if (Date.now() > parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') return forwarded.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function getAdminSession(req: Request): AdminSession | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return verifyToken(authHeader.slice(7).trim());
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const session = getAdminSession(req);
  if (!session) {
    res.status(401).json({ error: '관리자 인증 토큰이 유효하지 않거나 만료되었습니다.' });
    return;
  }
  (req as Request & { admin?: AdminSession }).admin = session;
  next();
}

function isSafeHttpUrl(raw: string): { ok: boolean; reason?: string } {
  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { ok: false, reason: 'http 또는 https 프로토콜만 허용됩니다.' };
    }
    const host = parsed.hostname.toLowerCase();
    const blockedHosts = ['localhost', '127.0.0.1', '0.0.0.0', '::1', '169.254.169.254'];
    if (
      blockedHosts.includes(host) ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return { ok: false, reason: '내부/루프백 네트워크 주소는 등록할 수 없습니다.' };
    }
    const suspicious = ['bit.ly/phish', 'free-robux', 'login-verify-urgent', 'claim-prize-now'];
    if (suspicious.some((s) => raw.toLowerCase().includes(s))) {
      return { ok: false, reason: '피싱 의심 패턴이 감지되었습니다.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: '올바른 URL 형식이 아닙니다.' };
  }
}

function scanUploadSafety(fileName: string, contentSample?: string): { safe: boolean; reason?: string } {
  const dangerousExt = ['.exe', '.bat', '.cmd', '.scr', '.vbs', '.ps1', '.msi', '.dll', '.sh'];
  const lower = fileName.toLowerCase();
  if (dangerousExt.some((ext) => lower.endsWith(ext))) {
    return { safe: false, reason: '실행 가능한 위험 확장자는 업로드가 차단됩니다.' };
  }
  if (contentSample) {
    const signatures = ['EICAR-STANDARD-ANTIVIRUS-TEST-FILE', 'eval(atob(', 'powershell -enc'];
    if (signatures.some((sig) => contentSample.toLowerCase().includes(sig.toLowerCase()))) {
      return { safe: false, reason: '악성 코드 시그니처가 감지되었습니다.' };
    }
  }
  return { safe: true };
}

// In-memory sliding window rate limiter
const rateWindows = new Map<string, number[]>();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Security headers & request protection
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  next();
});

// Firewall, rate limiting & lockdown middleware for /api/*
app.use('/api', (req, res, next) => {
  const store = getStore();
  const ip = getClientIp(req);
  store.security.requestCount += 1;

  if (store.security.blockedIps.includes(ip) && !store.security.allowedIps.includes(ip)) {
    logSecurityEvent('high', 'firewall', ip, req.path, '차단 목록 IP 접근 거부', true);
    res.status(403).json({ error: '보안 정책에 의해 접근이 차단된 IP입니다.' });
    return;
  }

  const now = Date.now();
  const limitPerMin = store.security.lockdown
    ? Math.max(20, Math.floor(store.security.rateLimitPerMin / 4))
    : store.security.rateLimitPerMin;
  const bucket = (rateWindows.get(ip) || []).filter((ts) => now - ts < 60_000);
  bucket.push(now);
  rateWindows.set(ip, bucket);

  if (bucket.length > limitPerMin) {
    logSecurityEvent('warning', 'rate_limit', ip, req.path, `분당 요청 제한 초과 (${bucket.length}/${limitPerMin})`, true);
    res.status(429).json({ error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
    return;
  }

  if (store.security.lockdown) {
    const allowedDuringLockdown =
      req.path.startsWith('/health') ||
      req.path.startsWith('/admin') ||
      req.path.startsWith('/security');
    if (!allowedDuringLockdown && !getAdminSession(req)) {
      logSecurityEvent('warning', 'lockdown', ip, req.path, '긴급 잠금 중 일반 요청 제한', true);
      res.status(503).json({
        error: '긴급 보안 잠금이 활성화되어 있습니다. 관리자 및 허용된 요청만 처리됩니다.',
        lockdown: true,
      });
      return;
    }
  }
  next();
});

// --- WebSocket Hub ---
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface ClientMeta {
  ws: WebSocket;
  uid: string;
  name: string;
  channelId: string;
}
const wsClients = new Set<ClientMeta>();

function broadcast(event: string, payload: unknown, channelId?: string): void {
  const data = JSON.stringify({ event, payload });
  for (const client of wsClients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (channelId && client.channelId !== channelId) continue;
    client.ws.send(data);
  }
}

function broadcastPresence(): void {
  const map = new Map<string, { uid: string; name: string; channelId: string }>();
  for (const c of wsClients) {
    if (c.ws.readyState === WebSocket.OPEN) {
      map.set(c.uid, { uid: c.uid, name: c.name, channelId: c.channelId });
    }
  }
  broadcast('presence:update', Array.from(map.values()));
}

wss.on('connection', (ws) => {
  const meta: ClientMeta = {
    ws,
    uid: `guest-${crypto.randomUUID().slice(0, 8)}`,
    name: '방문자',
    channelId: 'ch-plaza',
  };
  wsClients.add(meta);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as { type?: string; payload?: Record<string, unknown> };
      if (msg.type === 'hello' && msg.payload) {
        if (typeof msg.payload.uid === 'string') meta.uid = msg.payload.uid.slice(0, 128);
        if (typeof msg.payload.name === 'string') meta.name = msg.payload.name.slice(0, 40);
        if (typeof msg.payload.channelId === 'string') meta.channelId = msg.payload.channelId.slice(0, 80);
        broadcastPresence();
      } else if (msg.type === 'join' && msg.payload && typeof msg.payload.channelId === 'string') {
        meta.channelId = msg.payload.channelId.slice(0, 80);
        broadcastPresence();
      }
    } catch {
      // Ignore malformed frame
    }
  });

  ws.on('close', () => {
    wsClients.delete(meta);
    broadcastPresence();
  });
});

// --- Health & Bootstrap ---
app.get('/api/health', (_req, res) => {
  const store = getStore();
  res.json({
    ok: true,
    brand: 'One.base',
    lockdown: store.security.lockdown,
    onlineCount: wsClients.size,
  });
});

app.get('/api/notices', (_req, res) => {
  res.json({ notices: getStore().notices });
});

// --- Chat API ---
app.get('/api/chat/state', (req, res) => {
  const store = getStore();
  const channelId = typeof req.query.channelId === 'string' ? req.query.channelId : 'ch-plaza';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const messages = store.messages
    .filter((m) => m.channelId === channelId && (!search || m.content.toLowerCase().includes(search) || m.senderName.toLowerCase().includes(search)))
    .slice(-120);
  const presence = Array.from(wsClients)
    .filter((c) => c.ws.readyState === WebSocket.OPEN)
    .map((c) => ({ uid: c.uid, name: c.name, channelId: c.channelId }));
  res.json({ channels: store.channels, messages, presence });
});

app.post('/api/chat/channels', (req, res) => {
  const parsed = z.object({
    serverName: z.string().min(1).max(40).default('사용자 서버'),
    name: z.string().min(1).max(40),
    kind: z.enum(['public', 'private', 'group', 'dm']).default('public'),
    description: z.string().max(160).default(''),
    createdBy: z.string().min(1).max(60).default('멤버'),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '채널 정보를 확인해 주세요.' });
  const store = getStore();
  const ch = {
    id: `ch-${crypto.randomUUID().slice(0, 8)}`,
    ...parsed.data,
  };
  store.channels.push(ch);
  saveStore();
  broadcast('channel:created', ch);
  res.status(201).json({ channel: ch });
});

app.post('/api/chat/channels/:id/toggle', (req, res) => {
  const field = req.body?.field === 'pinned' ? 'pinned' : 'favorite';
  const store = getStore();
  const ch = store.channels.find((c) => c.id === req.params.id);
  if (!ch) return res.status(404).json({ error: '채널을 찾을 수 없습니다.' });
  ch[field] = !ch[field];
  saveStore();
  res.json({ channel: ch });
});

app.post('/api/chat/messages', (req, res) => {
  const parsed = z.object({
    channelId: z.string().min(1).max(80),
    senderId: z.string().min(1).max(128),
    senderName: z.string().min(1).max(40),
    content: z.string().min(1).max(1500),
    replyToId: z.string().max(80).optional(),
    replyPreview: z.string().max(120).optional(),
    attachmentName: z.string().max(120).optional(),
    attachmentType: z.enum(['image', 'video', 'file', 'voice']).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '메시지 형식이 올바르지 않습니다.' });

  if (parsed.data.attachmentName) {
    const scan = scanUploadSafety(parsed.data.attachmentName);
    if (!scan.safe) {
      logSecurityEvent('high', 'upload_scan', getClientIp(req), req.path, scan.reason || '위험 첨부 차단', true);
      return res.status(400).json({ error: scan.reason });
    }
  }

  const store = getStore();
  const msg = {
    id: `msg-${crypto.randomUUID().slice(0, 10)}`,
    ...parsed.data,
    reactions: {},
    createdAt: new Date().toISOString(),
  };
  store.messages.push(msg);
  if (store.messages.length > 1000) store.messages.shift();
  saveStore();
  broadcast('message:created', msg, msg.channelId);
  broadcast('world:activity', { type: 'chat', actor: msg.senderName, text: `${msg.senderName}: ${msg.content.slice(0, 60)}`, at: msg.createdAt });
  res.status(201).json({ message: msg });
});

app.patch('/api/chat/messages/:id', (req, res) => {
  const store = getStore();
  const msg = store.messages.find((m) => m.id === req.params.id);
  if (!msg) return res.status(404).json({ error: '메시지를 찾을 수 없습니다.' });
  const { senderId, content } = req.body as { senderId?: string; content?: string };
  if (msg.senderId !== senderId) return res.status(403).json({ error: '본인 메시지만 수정할 수 있습니다.' });
  if (typeof content !== 'string' || !content.trim() || content.length > 1500) {
    return res.status(400).json({ error: '내용을 확인해 주세요.' });
  }
  msg.content = content.trim();
  msg.edited = true;
  saveStore();
  broadcast('message:updated', msg, msg.channelId);
  res.json({ message: msg });
});

app.delete('/api/chat/messages/:id', (req, res) => {
  const store = getStore();
  const msg = store.messages.find((m) => m.id === req.params.id);
  if (!msg) return res.status(404).json({ error: '메시지를 찾을 수 없습니다.' });
  const senderId = typeof req.query.senderId === 'string' ? req.query.senderId : '';
  const admin = getAdminSession(req);
  if (msg.senderId !== senderId && !admin) {
    return res.status(403).json({ error: '삭제 권한이 없습니다.' });
  }
  msg.content = '삭제된 메시지입니다.';
  msg.deleted = true;
  saveStore();
  broadcast('message:updated', msg, msg.channelId);
  res.json({ message: msg });
});

app.post('/api/chat/messages/:id/react', (req, res) => {
  const parsed = z.object({ emoji: z.string().min(1).max(8), uid: z.string().min(1).max(128) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '반응 정보를 확인해 주세요.' });
  const store = getStore();
  const msg = store.messages.find((m) => m.id === req.params.id);
  if (!msg) return res.status(404).json({ error: '메시지를 찾을 수 없습니다.' });
  const list = msg.reactions[parsed.data.emoji] || [];
  if (list.includes(parsed.data.uid)) {
    msg.reactions[parsed.data.emoji] = list.filter((u) => u !== parsed.data.uid);
  } else {
    msg.reactions[parsed.data.emoji] = [...list, parsed.data.uid];
  }
  saveStore();
  broadcast('message:updated', msg, msg.channelId);
  res.json({ message: msg });
});

// --- Game Center API ---
app.get('/api/games', (_req, res) => {
  res.json({ games: getStore().games });
});

app.post('/api/games', (req, res) => {
  const parsed = z.object({
    title: z.string().min(1).max(60),
    genre: z.enum(['아케이드', '퍼즐', '레이싱', '전략', '사용자 제작']),
    description: z.string().min(1).max(400),
    creatorName: z.string().min(1).max(40),
    creatorId: z.string().min(1).max(128),
    version: z.string().min(1).max(20).default('1.0.0'),
    customHtml: z.string().max(40000).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '게임 정보를 확인해 주세요.' });
  const store = getStore();
  const now = new Date().toISOString();
  const game = {
    id: `game-${crypto.randomUUID().slice(0, 8)}`,
    ...parsed.data,
    thumbnail: '/src/assets/images/onebase_game_arcade_1797854531650.jpg',
    builtinType: 'custom_html' as const,
    plays: 0,
    favorites: 0,
    createdAt: now,
    updatedAt: now,
  };
  store.games.unshift(game);
  grantPoints(parsed.data.creatorId, parsed.data.creatorName, 40, `게임 등록: ${game.title}`);
  saveStore();
  broadcast('world:activity', { type: 'game', actor: game.creatorName, text: `${game.creatorName}님이 새 게임 "${game.title}"을(를) 등록했습니다.`, at: now });
  res.status(201).json({ game });
});

app.post('/api/games/:id/play', (req, res) => {
  const store = getStore();
  const game = store.games.find((g) => g.id === req.params.id);
  if (!game) return res.status(404).json({ error: '게임을 찾을 수 없습니다.' });
  game.plays += 1;
  saveStore();
  res.json({ plays: game.plays });
});

// --- Download Center API (Server-verified download codes!) ---
function publicDownloadView(d: ReturnType<typeof getStore>['downloads'][number]) {
  return {
    id: d.id,
    name: d.name,
    category: d.category,
    description: d.description,
    usage: d.usage,
    installGuide: d.installGuide,
    version: d.version,
    changelog: d.changelog,
    fileSizeLabel: d.fileSizeLabel,
    creatorName: d.creatorName,
    creatorId: d.creatorId,
    previewImage: d.previewImage,
    tags: d.tags,
    mode: d.mode,
    downloads: d.downloads,
    likes: d.likes,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    // IMPORTANT: never leak payloadUrl or codeHash for code-gated downloads!
  };
}

app.get('/api/downloads', (_req, res) => {
  const store = getStore();
  res.json({
    items: store.downloads.map(publicDownloadView),
    comments: store.downloadComments,
    categories: store.downloadCategories,
  });
});

app.post('/api/downloads', (req, res) => {
  const store = getStore();
  const parsed = z.object({
    name: z.string().min(1).max(80),
    category: z.string().min(1).max(40),
    description: z.string().min(1).max(600),
    usage: z.string().max(400).default(''),
    installGuide: z.string().max(400).default(''),
    version: z.string().min(1).max(24).default('1.0.0'),
    changelog: z.string().max(240).default('최초 등록'),
    fileSizeLabel: z.string().max(24).default('1.0 MB'),
    creatorName: z.string().min(1).max(40),
    creatorId: z.string().min(1).max(128),
    tags: z.array(z.string().max(24)).max(8).default([]),
    mode: z.enum(['free', 'code']),
    downloadCode: z.string().max(64).optional(),
    fileName: z.string().min(1).max(120).default('resource.txt'),
    payloadUrl: z.string().min(8).max(400).default('https://example.com/onebase-file'),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '업로드 항목 정보를 확인해 주세요.' });
  if (!store.downloadCategories.includes(parsed.data.category)) {
    return res.status(400).json({ error: '허용되지 않거나 삭제된 카테고리입니다.' });
  }

  const urlCheck = isSafeHttpUrl(parsed.data.payloadUrl);
  if (!urlCheck.ok) return res.status(400).json({ error: urlCheck.reason });

  const fileScan = scanUploadSafety(parsed.data.fileName, parsed.data.description);
  if (!fileScan.safe) {
    logSecurityEvent('high', 'upload_scan', getClientIp(req), req.path, fileScan.reason || '위험 파일 차단', true);
    return res.status(400).json({ error: fileScan.reason });
  }

  if (parsed.data.mode === 'code' && (!parsed.data.downloadCode || parsed.data.downloadCode.trim().length < 4)) {
    return res.status(400).json({ error: '다운로드 코드는 최소 4자 이상 입력해 주세요.' });
  }

  const now = new Date().toISOString();
  const entry = {
    id: `dl-${crypto.randomUUID().slice(0, 8)}`,
    name: parsed.data.name,
    category: parsed.data.category,
    description: parsed.data.description,
    usage: parsed.data.usage,
    installGuide: parsed.data.installGuide,
    version: parsed.data.version,
    changelog: parsed.data.changelog,
    fileSizeLabel: parsed.data.fileSizeLabel,
    creatorName: parsed.data.creatorName,
    creatorId: parsed.data.creatorId,
    previewImage: parsed.data.category.includes('Minecraft')
      ? '/src/assets/images/onebase_download_mc_1797854531478.jpg'
      : '/src/assets/images/onebase_hero_backdrop_1797854529294.jpg',
    tags: parsed.data.tags,
    mode: parsed.data.mode,
    codeHash: parsed.data.mode === 'code' && parsed.data.downloadCode ? hashSecret(parsed.data.downloadCode.trim()) : undefined,
    payloadUrl: parsed.data.payloadUrl,
    fileName: parsed.data.fileName,
    downloads: 0,
    likes: 0,
    createdAt: now,
    updatedAt: now,
  };
  store.downloads.unshift(entry);
  grantPoints(entry.creatorId, entry.creatorName, 30, `콘텐츠 업로드: ${entry.name}`);
  saveStore();
  res.status(201).json({ item: publicDownloadView(entry) });
});

app.post('/api/downloads/:id/request', (req, res) => {
  const store = getStore();
  const entry = store.downloads.find((d) => d.id === req.params.id);
  if (!entry) return res.status(404).json({ error: '콘텐츠를 찾을 수 없습니다.' });

  if (entry.mode === 'code') {
    const submitted = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!submitted || !entry.codeHash || !verifySecret(submitted, entry.codeHash)) {
      logSecurityEvent('warning', 'download_code', getClientIp(req), req.path, `다운로드 코드 불일치: ${entry.name}`, true);
      return res.status(403).json({ error: '다운로드 코드가 일치하지 않습니다. 제작자에게 받은 코드를 다시 확인해 주세요.' });
    }
  }

  entry.downloads += 1;
  saveStore();
  res.json({
    ok: true,
    fileName: entry.fileName,
    downloadUrl: entry.payloadUrl,
    downloads: entry.downloads,
  });
});

app.post('/api/downloads/:id/update-code', (req, res) => {
  const store = getStore();
  const entry = store.downloads.find((d) => d.id === req.params.id);
  if (!entry) return res.status(404).json({ error: '콘텐츠를 찾을 수 없습니다.' });
  const { requesterId, newCode } = req.body as { requesterId?: string; newCode?: string };
  if (entry.creatorId !== requesterId && !getAdminSession(req)) {
    return res.status(403).json({ error: '제작자 또는 관리자만 다운로드 코드를 변경할 수 있습니다.' });
  }
  if (!newCode || newCode.trim().length < 4) {
    return res.status(400).json({ error: '새 코드는 4자 이상이어야 합니다.' });
  }
  entry.mode = 'code';
  entry.codeHash = hashSecret(newCode.trim());
  entry.updatedAt = new Date().toISOString();
  saveStore();
  res.json({ ok: true });
});

app.post('/api/downloads/:id/like', (req, res) => {
  const store = getStore();
  const entry = store.downloads.find((d) => d.id === req.params.id);
  if (!entry) return res.status(404).json({ error: '콘텐츠를 찾을 수 없습니다.' });
  entry.likes += 1;
  saveStore();
  res.json({ likes: entry.likes });
});

app.post('/api/downloads/:id/comments', (req, res) => {
  const parsed = z.object({ author: z.string().min(1).max(40), text: z.string().min(1).max(400) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '댓글 내용을 입력해 주세요.' });
  const store = getStore();
  const list = store.downloadComments[req.params.id] || [];
  const comment = { id: crypto.randomUUID().slice(0, 8), ...parsed.data, createdAt: new Date().toISOString() };
  store.downloadComments[req.params.id] = [comment, ...list];
  saveStore();
  res.status(201).json({ comment });
});

// --- Events API ---
app.get('/api/events', (_req, res) => {
  res.json({ events: getStore().events });
});

app.post('/api/events/:id/join', (req, res) => {
  const parsed = z.object({ uid: z.string().min(1).max(128), name: z.string().min(1).max(40) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '사용자 정보가 필요합니다.' });
  const store = getStore();
  const ev = store.events.find((e) => e.id === req.params.id);
  if (!ev) return res.status(404).json({ error: '이벤트를 찾을 수 없습니다.' });
  if (!ev.participants[parsed.data.uid]) {
    ev.participants[parsed.data.uid] = {
      name: parsed.data.name,
      progress: 1,
      claimed: false,
      joinedAt: new Date().toISOString(),
    };
  } else {
    ev.participants[parsed.data.uid].progress = Math.min(ev.goalCount, ev.participants[parsed.data.uid].progress + 1);
  }
  saveStore();
  res.json({ event: ev });
});

app.post('/api/events/:id/claim', (req, res) => {
  const parsed = z.object({ uid: z.string().min(1).max(128), name: z.string().min(1).max(40) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '사용자 정보가 필요합니다.' });
  const store = getStore();
  const ev = store.events.find((e) => e.id === req.params.id);
  if (!ev) return res.status(404).json({ error: '이벤트를 찾을 수 없습니다.' });
  const p = ev.participants[parsed.data.uid];
  if (!p) return res.status(400).json({ error: '먼저 이벤트에 참여해 주세요.' });
  if (p.claimed) return res.status(409).json({ error: '이미 보상을 수령했습니다.' });
  if (p.progress < ev.goalCount) return res.status(400).json({ error: '진행 조건을 먼저 달성해 주세요.' });
  p.claimed = true;
  const result = grantPoints(parsed.data.uid, parsed.data.name, ev.rewardPoints, `이벤트 보상: ${ev.title}`, 'earn', `ev-claim-${ev.id}-${parsed.data.uid}`);
  if (!result.wallet.badges.includes(ev.rewardBadge)) {
    result.wallet.badges.push(ev.rewardBadge);
  }
  saveStore();
  res.json({ event: ev, wallet: result.wallet });
});

// --- Points & Atomic Point Shop API ---
app.get('/api/wallet/:uid', (req, res) => {
  const store = getStore();
  const name = typeof req.query.name === 'string' ? req.query.name : '멤버';
  const wallet = ensureWallet(req.params.uid, name);
  const transactions = store.transactions.filter((t) => t.uid === req.params.uid).slice(0, 40);
  res.json({ wallet, transactions });
});

app.post('/api/points/check-in', (req, res) => {
  const parsed = z.object({ uid: z.string().min(1).max(128), name: z.string().min(1).max(40) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '사용자 정보가 필요합니다.' });
  const wallet = ensureWallet(parsed.data.uid, parsed.data.name);
  const today = new Date().toISOString().slice(0, 10);
  if (wallet.lastCheckIn === today) {
    return res.status(409).json({ error: '오늘 출석 체크를 이미 완료했습니다.' });
  }
  wallet.lastCheckIn = today;
  const result = grantPoints(parsed.data.uid, parsed.data.name, 50, '일일 출석 보상', 'earn', `checkin-${parsed.data.uid}-${today}`);
  res.json({ wallet: result.wallet, tx: result.tx });
});

app.get('/api/shop', (_req, res) => {
  res.json({ items: getStore().shopItems });
});

app.post('/api/shop/purchase', (req, res) => {
  const parsed = z.object({
    uid: z.string().min(1).max(128),
    name: z.string().min(1).max(40),
    itemId: z.string().min(1).max(80),
    idempotencyKey: z.string().min(8).max(128),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '구매 요청 정보가 올바르지 않습니다.' });

  const store = getStore();
  if (store.usedIdempotencyKeys.includes(parsed.data.idempotencyKey)) {
    return res.status(409).json({ error: '중복된 구매 요청이 차단되었습니다.' });
  }

  const item = store.shopItems.find((i) => i.id === parsed.data.itemId && i.active);
  if (!item) return res.status(404).json({ error: '판매 중인 상품을 찾을 수 없습니다.' });
  if (item.stock <= 0) return res.status(409).json({ error: '재고가 소진되었습니다.' });

  const wallet = ensureWallet(parsed.data.uid, parsed.data.name);
  const ownedCount = wallet.inventory.filter((id) => id === item.id).length;
  if (ownedCount >= item.limitPerUser) {
    return res.status(409).json({ error: '계정당 구매 제한 수량을 초과했습니다.' });
  }
  if (wallet.points < item.price) {
    return res.status(400).json({ error: '보유 포인트가 부족합니다.' });
  }

  // Single atomic mutation before persisting
  item.stock -= 1;
  wallet.inventory.push(item.id);
  if (item.category === '배지' && !wallet.badges.includes(item.name)) wallet.badges.push(item.name);
  if (item.category === '칭호') wallet.activeTitle = item.name.replace('칭호: ', '');
  const result = grantPoints(
    parsed.data.uid,
    parsed.data.name,
    -item.price,
    `상점 구매: ${item.name}`,
    'spend',
    parsed.data.idempotencyKey,
    item.id,
  );
  res.json({ ok: true, wallet: result.wallet, item, tx: result.tx });
});

app.post('/api/shop/refund', requireAdmin, (req, res) => {
  const parsed = z.object({ uid: z.string().min(1), itemId: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '환불 정보를 확인해 주세요.' });
  const store = getStore();
  const item = store.shopItems.find((i) => i.id === parsed.data.itemId);
  const wallet = store.wallets[parsed.data.uid];
  if (!item || !wallet || !wallet.inventory.includes(item.id)) {
    return res.status(404).json({ error: '구매 내역을 찾을 수 없습니다.' });
  }
  wallet.inventory = wallet.inventory.filter((id) => id !== item.id);
  item.stock += 1;
  const result = grantPoints(wallet.uid, wallet.displayName, item.price, `상점 환불: ${item.name}`, 'refund', undefined, item.id);
  const admin = (req as Request & { admin: AdminSession }).admin;
  logAudit(admin.uid, admin.email, 'SHOP_REFUND', wallet.uid, `${item.name} (${item.price}P) 환불`);
  res.json({ ok: true, wallet: result.wallet });
});

// --- Links URL Validation API (Free, never charges points) ---
app.post('/api/links/check', (req, res) => {
  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const check = isSafeHttpUrl(url);
  if (!check.ok) {
    return res.status(400).json({ safe: false, reason: check.reason });
  }
  res.json({ safe: true, url });
});

// --- Server-Side Gemini AI Tools API ---
app.post('/api/ai/run', async (req, res) => {
  const parsed = z.object({
    mode: z.enum(['chat', 'write', 'summarize', 'translate', 'code', 'qa', 'chat_summary', 'reply_suggest']),
    prompt: z.string().min(1).max(8000),
    history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(4000) })).max(12).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '입력 내용을 확인해 주세요.' });

  try {
    const output = await runOnebaseAi(parsed.data.mode as AiToolMode, parsed.data.prompt, parsed.data.history);
    res.json({ output, model: 'gemini-helium' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI 처리 중 오류가 발생했습니다.';
    getStore().security.errorCount += 1;
    res.status(502).json({ error: message });
  }
});

app.get('/api/ai/status', (_req, res) => {
  const hasKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  res.json({ connected: hasKey, model: 'gemini-helium' });
});

// --- Admin Authentication & Verification Code ---
app.get('/api/admin/status', (req, res) => {
  const store = getStore();
  const envConfigured = Boolean(process.env.ONEBASE_ADMIN_CODE && process.env.ONEBASE_ADMIN_CODE.trim().length >= 4);
  const setupRequired = !envConfigured && !store.adminCodeHash;
  const session = getAdminSession(req);
  res.json({
    setupRequired,
    envConfigured,
    authenticated: Boolean(session),
    admin: session ? { uid: session.uid, email: session.email, role: session.role } : null,
  });
});

app.post('/api/admin/setup', (req, res) => {
  const store = getStore();
  const envConfigured = Boolean(process.env.ONEBASE_ADMIN_CODE && process.env.ONEBASE_ADMIN_CODE.trim().length >= 4);
  if (envConfigured || store.adminCodeHash) {
    return res.status(409).json({ error: '관리자 인증 코드가 이미 설정되어 있습니다.' });
  }
  const parsed = z.object({
    uid: z.string().min(1).max(128),
    email: z.string().email(),
    code: z.string().min(6).max(64),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '관리자 인증 코드는 최소 6자 이상으로 설정해 주세요.' });

  store.adminCodeHash = hashSecret(parsed.data.code);
  if (!store.adminUids.includes(parsed.data.uid)) store.adminUids.push(parsed.data.uid);
  store.admins.push({
    uid: parsed.data.uid,
    email: parsed.data.email,
    role: 'superadmin',
    grantedAt: new Date().toISOString(),
  });
  logAudit(parsed.data.uid, parsed.data.email, 'ADMIN_BOOTSTRAP', 'system', '최초 관리자 인증 코드 설정');
  saveStore();

  const token = signToken({
    uid: parsed.data.uid,
    email: parsed.data.email,
    role: 'superadmin',
    issuedAt: Date.now(),
    expiresAt: Date.now() + 1000 * 60 * 60 * 8,
  });
  res.json({ token, admin: { uid: parsed.data.uid, email: parsed.data.email, role: 'superadmin' } });
});

app.post('/api/admin/verify', (req, res) => {
  const parsed = z.object({
    uid: z.string().min(1).max(128),
    email: z.string().email(),
    code: z.string().min(1).max(64),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '이메일과 관리자 인증 코드를 입력해 주세요.' });

  const store = getStore();
  const envCode = process.env.ONEBASE_ADMIN_CODE?.trim();
  let verified = false;
  if (envCode && envCode.length >= 4) {
    const a = Buffer.from(parsed.data.code);
    const b = Buffer.from(envCode);
    verified = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else if (store.adminCodeHash) {
    verified = verifySecret(parsed.data.code, store.adminCodeHash);
  }

  if (!verified) {
    logSecurityEvent('high', 'admin_auth', getClientIp(req), req.path, `관리자 인증 코드 실패 (${parsed.data.email})`, true);
    return res.status(403).json({ error: '관리자 인증 코드가 올바르지 않습니다.' });
  }

  if (!store.adminUids.includes(parsed.data.uid)) {
    store.adminUids.push(parsed.data.uid);
    store.admins.push({
      uid: parsed.data.uid,
      email: parsed.data.email,
      role: 'admin',
      grantedAt: new Date().toISOString(),
    });
  }
  const role = store.admins.find((a) => a.uid === parsed.data.uid)?.role || 'admin';
  logAudit(parsed.data.uid, parsed.data.email, 'ADMIN_LOGIN', 'session', '관리자 인증 코드 검증 성공');

  const token = signToken({
    uid: parsed.data.uid,
    email: parsed.data.email,
    role,
    issuedAt: Date.now(),
    expiresAt: Date.now() + 1000 * 60 * 60 * 8,
  });
  res.json({ token, admin: { uid: parsed.data.uid, email: parsed.data.email, role } });
});

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const store = getStore();
  res.json({
    users: Object.values(store.wallets),
    admins: store.admins,
    notices: store.notices,
    events: store.events,
    games: store.games.map((g) => ({ id: g.id, title: g.title, genre: g.genre, creatorName: g.creatorName, plays: g.plays })),
    downloads: store.downloads.map(publicDownloadView),
    downloadCategories: store.downloadCategories,
    gamesCount: store.games.length,
    downloadsCount: store.downloads.length,
    messagesCount: store.messages.length,
    auditLogs: store.auditLogs.slice(0, 80),
  });
});

app.post('/api/admin/download-categories', requireAdmin, (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(1).max(32) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '카테고리 이름을 1~32자로 입력해 주세요.' });
  const store = getStore();
  if (store.downloadCategories.includes(parsed.data.name)) {
    return res.status(409).json({ error: '이미 존재하는 카테고리입니다.' });
  }
  store.downloadCategories.push(parsed.data.name);
  const admin = (req as Request & { admin: AdminSession }).admin;
  logAudit(admin.uid, admin.email, 'CATEGORY_ADD', parsed.data.name, '다운로드 카테고리 추가');
  saveStore();
  res.status(201).json({ categories: store.downloadCategories });
});

app.delete('/api/admin/download-categories/:name', requireAdmin, (req, res) => {
  const name = decodeURIComponent(req.params.name);
  const store = getStore();
  if (!store.downloadCategories.includes(name)) {
    return res.status(404).json({ error: '카테고리를 찾을 수 없습니다.' });
  }
  store.downloadCategories = store.downloadCategories.filter((c) => c !== name);
  const admin = (req as Request & { admin: AdminSession }).admin;
  logAudit(admin.uid, admin.email, 'CATEGORY_DELETE', name, '다운로드 카테고리 삭제');
  saveStore();
  res.json({ categories: store.downloadCategories });
});

app.delete('/api/admin/downloads/:id', requireAdmin, (req, res) => {
  const store = getStore();
  const idx = store.downloads.findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: '다운로드 항목을 찾을 수 없습니다.' });
  const [removed] = store.downloads.splice(idx, 1);
  delete store.downloadComments[req.params.id];
  const admin = (req as Request & { admin: AdminSession }).admin;
  logAudit(admin.uid, admin.email, 'DOWNLOAD_DELETE', removed.id, removed.name);
  saveStore();
  res.json({ ok: true });
});

app.delete('/api/admin/games/:id', requireAdmin, (req, res) => {
  const store = getStore();
  const idx = store.games.findIndex((g) => g.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: '게임을 찾을 수 없습니다.' });
  const [removed] = store.games.splice(idx, 1);
  const admin = (req as Request & { admin: AdminSession }).admin;
  logAudit(admin.uid, admin.email, 'GAME_DELETE', removed.id, removed.title);
  saveStore();
  res.json({ ok: true });
});

app.delete('/api/admin/notices/:id', requireAdmin, (req, res) => {
  const store = getStore();
  const idx = store.notices.findIndex((n) => n.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: '공지를 찾을 수 없습니다.' });
  const [removed] = store.notices.splice(idx, 1);
  const admin = (req as Request & { admin: AdminSession }).admin;
  logAudit(admin.uid, admin.email, 'NOTICE_DELETE', removed.id, removed.title);
  saveStore();
  res.json({ ok: true });
});

app.delete('/api/admin/events/:id', requireAdmin, (req, res) => {
  const store = getStore();
  const idx = store.events.findIndex((e) => e.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: '이벤트를 찾을 수 없습니다.' });
  const [removed] = store.events.splice(idx, 1);
  const admin = (req as Request & { admin: AdminSession }).admin;
  logAudit(admin.uid, admin.email, 'EVENT_DELETE', removed.id, removed.title);
  saveStore();
  res.json({ ok: true });
});

app.post('/api/admin/users/:uid/status', requireAdmin, (req, res) => {
  const parsed = z.object({
    status: z.enum(['active', 'suspended_temp', 'suspended_perm']),
    reason: z.string().max(240).default(''),
    suspendUntil: z.string().max(64).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '상태 정보를 확인해 주세요.' });
  const wallet = ensureWallet(req.params.uid);
  wallet.status = parsed.data.status;
  wallet.suspendReason = parsed.data.reason;
  wallet.suspendUntil = parsed.data.suspendUntil;
  const admin = (req as Request & { admin: AdminSession }).admin;
  logAudit(admin.uid, admin.email, 'USER_STATUS', req.params.uid, `${parsed.data.status} / ${parsed.data.reason}`);
  saveStore();
  res.json({ wallet });
});

app.post('/api/admin/users/:uid/points', requireAdmin, (req, res) => {
  const parsed = z.object({ amount: z.number().int().min(-100000).max(100000), reason: z.string().min(1).max(160) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '포인트 조정 값을 확인해 주세요.' });
  const wallet = ensureWallet(req.params.uid);
  const result = grantPoints(wallet.uid, wallet.displayName, parsed.data.amount, `관리자 조정: ${parsed.data.reason}`, 'admin');
  const admin = (req as Request & { admin: AdminSession }).admin;
  logAudit(admin.uid, admin.email, 'POINTS_ADJUST', wallet.uid, `${parsed.data.amount}P (${parsed.data.reason})`);
  res.json({ wallet: result.wallet });
});

app.post('/api/admin/notices', requireAdmin, (req, res) => {
  const parsed = z.object({ title: z.string().min(1).max(120), body: z.string().min(1).max(1500) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '공지 내용을 입력해 주세요.' });
  const admin = (req as Request & { admin: AdminSession }).admin;
  const notice = {
    id: `notice-${crypto.randomUUID().slice(0, 8)}`,
    title: parsed.data.title,
    body: parsed.data.body,
    createdBy: admin.email,
    createdAt: new Date().toISOString(),
  };
  getStore().notices.unshift(notice);
  logAudit(admin.uid, admin.email, 'NOTICE_PUBLISH', notice.id, notice.title);
  saveStore();
  broadcast('notice:published', notice);
  res.status(201).json({ notice });
});

app.post('/api/admin/events', requireAdmin, (req, res) => {
  const parsed = z.object({
    title: z.string().min(1).max(80),
    description: z.string().min(1).max(400),
    condition: z.string().min(1).max(200),
    rewardPoints: z.number().int().min(0).max(50000),
    rewardBadge: z.string().min(1).max(40),
    goalCount: z.number().int().min(1).max(50),
    notice: z.string().max(240).default(''),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '이벤트 정보를 확인해 주세요.' });
  const admin = (req as Request & { admin: AdminSession }).admin;
  const now = new Date().toISOString();
  const ev = {
    id: `ev-${crypto.randomUUID().slice(0, 8)}`,
    ...parsed.data,
    image: '/src/assets/images/onebase_event_season_1797854532023.jpg',
    startAt: now,
    endAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString(),
    status: '진행 중' as const,
    participants: {},
  };
  getStore().events.unshift(ev);
  logAudit(admin.uid, admin.email, 'EVENT_CREATE', ev.id, ev.title);
  saveStore();
  res.status(201).json({ event: ev });
});

// --- Standalone Security Console API ---
app.get('/api/security/status', requireAdmin, (_req, res) => {
  const store = getStore();
  const mem = process.memoryUsage();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const cpuLoad = os.loadavg()[0] || 0;
  res.json({
    uptimeSec: Math.floor(process.uptime()),
    cpuLoad: Number(cpuLoad.toFixed(2)),
    cpuCount: os.cpus().length,
    memoryUsedMb: Math.round(mem.rss / 1024 / 1024),
    systemMemPercent: Math.round(((totalMem - freeMem) / totalMem) * 100),
    nodeVersion: process.version,
    platform: process.platform,
    lockdown: store.security.lockdown,
    lockdownReason: store.security.lockdownReason,
    lockdownAt: store.security.lockdownAt,
    blockedIps: store.security.blockedIps,
    allowedIps: store.security.allowedIps,
    rateLimitPerMin: store.security.rateLimitPerMin,
    requestCount: store.security.requestCount,
    errorCount: store.security.errorCount,
    blockedCount: store.security.blockedCount,
    lastBackupAt: store.security.lastBackupAt,
    events: store.security.events.slice(0, 60),
    wsConnections: wsClients.size,
  });
});

app.post('/api/security/firewall', requireAdmin, (req, res) => {
  const parsed = z.object({
    action: z.enum(['block', 'unblock', 'allow', 'unallow', 'rate_limit']),
    ip: z.string().max(64).optional(),
    rateLimitPerMin: z.number().int().min(10).max(2000).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '방화벽 설정을 확인해 주세요.' });
  const store = getStore();
  const admin = (req as Request & { admin: AdminSession }).admin;

  if (parsed.data.action === 'rate_limit' && parsed.data.rateLimitPerMin) {
    store.security.rateLimitPerMin = parsed.data.rateLimitPerMin;
    logAudit(admin.uid, admin.email, 'RATE_LIMIT_UPDATE', 'security', `분당 제한: ${parsed.data.rateLimitPerMin}`);
  } else if (parsed.data.ip) {
    const ip = parsed.data.ip.trim();
    if (parsed.data.action === 'block' && !store.security.blockedIps.includes(ip)) store.security.blockedIps.push(ip);
    if (parsed.data.action === 'unblock') store.security.blockedIps = store.security.blockedIps.filter((i) => i !== ip);
    if (parsed.data.action === 'allow' && !store.security.allowedIps.includes(ip)) store.security.allowedIps.push(ip);
    if (parsed.data.action === 'unallow') store.security.allowedIps = store.security.allowedIps.filter((i) => i !== ip);
    logAudit(admin.uid, admin.email, `FIREWALL_${parsed.data.action.toUpperCase()}`, ip, '방화벽 IP 목록 변경');
  }
  saveStore();
  res.json({ security: store.security });
});

app.post('/api/security/lockdown', requireAdmin, (req, res) => {
  const parsed = z.object({ active: z.boolean(), reason: z.string().max(240).default('관리자 수동 긴급 잠금') }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '잠금 설정을 확인해 주세요.' });
  const store = getStore();
  const admin = (req as Request & { admin: AdminSession }).admin;
  store.security.lockdown = parsed.data.active;
  store.security.lockdownReason = parsed.data.active ? parsed.data.reason : '';
  store.security.lockdownAt = parsed.data.active ? new Date().toISOString() : null;
  logSecurityEvent(
    parsed.data.active ? 'critical' : 'info',
    'lockdown',
    getClientIp(req),
    req.path,
    parsed.data.active ? `긴급 보안 잠금 활성화: ${parsed.data.reason}` : '긴급 보안 잠금 해제 및 정상 복구',
    parsed.data.active,
  );
  logAudit(admin.uid, admin.email, parsed.data.active ? 'LOCKDOWN_ON' : 'LOCKDOWN_OFF', 'platform', parsed.data.reason);
  saveStore();
  broadcast('security:lockdown', { lockdown: store.security.lockdown, reason: store.security.lockdownReason });
  res.json({ lockdown: store.security.lockdown, reason: store.security.lockdownReason, lockdownAt: store.security.lockdownAt });
});

app.post('/api/security/backup', requireAdmin, (_req, res) => {
  const store = getStore();
  const now = new Date().toISOString();
  store.security.lastBackupAt = now;
  saveStore();
  res.json({ ok: true, lastBackupAt: now });
});

// --- Search Engine Indexing Routes (Google, Chrome, Microsoft Edge / Bing) ---
app.get('/robots.txt', (req, res) => {
  const baseUrl = (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL')
    ? process.env.APP_URL.replace(/\/$/, '')
    : `${req.protocol}://${req.get('host')}`;
  res.type('text/plain').send(`User-agent: *\nAllow: /\nSitemap: ${baseUrl}/sitemap.xml\n`);
});

app.get('/sitemap.xml', (req, res) => {
  const baseUrl = (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL')
    ? process.env.APP_URL.replace(/\/$/, '')
    : `${req.protocol}://${req.get('host')}`;
  const today = new Date().toISOString().slice(0, 10);
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${baseUrl}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${baseUrl}/security</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.6</priority>
  </url>
</urlset>`);
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`One.base server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start One.base server:', err);
  process.exit(1);
});
