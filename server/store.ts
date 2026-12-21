import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'onebase_store.json');

export function hashSecret(value: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(value, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifySecret(value: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(value, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export interface ChatMessage {
  id: string;
  channelId: string;
  senderId: string;
  senderName: string;
  content: string;
  replyToId?: string;
  replyPreview?: string;
  attachmentName?: string;
  attachmentType?: 'image' | 'video' | 'file' | 'voice';
  reactions: Record<string, string[]>;
  edited?: boolean;
  deleted?: boolean;
  createdAt: string;
}

export interface ChatChannel {
  id: string;
  serverName: string;
  name: string;
  kind: 'public' | 'private' | 'group' | 'dm';
  description: string;
  pinned?: boolean;
  favorite?: boolean;
  createdBy: string;
}

export interface GameEntry {
  id: string;
  title: string;
  genre: '아케이드' | '퍼즐' | '레이싱' | '전략' | '사용자 제작';
  description: string;
  creatorName: string;
  creatorId: string;
  version: string;
  thumbnail: string;
  builtinType?: 'cube_match' | 'obsidian_drift' | 'signal_grid' | 'custom_html';
  customHtml?: string;
  plays: number;
  favorites: number;
  createdAt: string;
  updatedAt: string;
}

export interface DownloadEntry {
  id: string;
  name: string;
  category: string;
  description: string;
  usage: string;
  installGuide: string;
  version: string;
  changelog: string;
  fileSizeLabel: string;
  creatorName: string;
  creatorId: string;
  previewImage: string;
  tags: string[];
  mode: 'free' | 'code';
  codeHash?: string;
  payloadUrl: string;
  fileName: string;
  downloads: number;
  likes: number;
  createdAt: string;
  updatedAt: string;
}

export interface EventEntry {
  id: string;
  title: string;
  description: string;
  image: string;
  startAt: string;
  endAt: string;
  condition: string;
  rewardPoints: number;
  rewardBadge: string;
  goalCount: number;
  status: '진행 중' | '예정' | '종료';
  notice: string;
  participants: Record<string, { name: string; progress: number; claimed: boolean; joinedAt: string }>;
}

export interface ShopItem {
  id: string;
  name: string;
  description: string;
  category: '테마' | '배지' | '칭호' | '프로필 장식' | '위젯' | '게임 보상' | '제작자 상품';
  price: number;
  stock: number;
  limitPerUser: number;
  previewStyle: string;
  deliveryType: string;
  active: boolean;
}

export interface WalletAccount {
  uid: string;
  displayName: string;
  points: number;
  xp: number;
  level: number;
  lastCheckIn?: string;
  inventory: string[];
  badges: string[];
  activeTitle?: string;
  friends: string[];
  status: 'active' | 'suspended_temp' | 'suspended_perm';
  suspendReason?: string;
  suspendUntil?: string;
  activity: { id: string; text: string; createdAt: string }[];
}

export interface PointTx {
  id: string;
  uid: string;
  amount: number;
  type: 'earn' | 'spend' | 'refund' | 'admin';
  reason: string;
  idempotencyKey?: string;
  itemId?: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorEmail: string;
  action: string;
  target: string;
  detail: string;
  createdAt: string;
}

export interface SecurityEvent {
  id: string;
  severity: 'info' | 'warning' | 'high' | 'critical';
  category: string;
  ip: string;
  path: string;
  message: string;
  blocked: boolean;
  createdAt: string;
}

export interface OnebaseStore {
  adminCodeHash: string | null;
  adminUids: string[];
  admins: { uid: string; email: string; role: 'superadmin' | 'admin'; grantedAt: string }[];
  channels: ChatChannel[];
  messages: ChatMessage[];
  games: GameEntry[];
  downloads: DownloadEntry[];
  downloadCategories: string[];
  downloadComments: Record<string, { id: string; author: string; text: string; createdAt: string }[]>;
  events: EventEntry[];
  shopItems: ShopItem[];
  wallets: Record<string, WalletAccount>;
  transactions: PointTx[];
  usedIdempotencyKeys: string[];
  notices: { id: string; title: string; body: string; createdBy: string; createdAt: string }[];
  auditLogs: AuditLog[];
  security: {
    lockdown: boolean;
    lockdownReason: string;
    lockdownAt: string | null;
    blockedIps: string[];
    allowedIps: string[];
    rateLimitPerMin: number;
    requestCount: number;
    errorCount: number;
    blockedCount: number;
    events: SecurityEvent[];
    lastBackupAt: string | null;
  };
}

function createInitialStore(): OnebaseStore {
  const now = new Date().toISOString();
  const futureDate = new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString();
  return {
    adminCodeHash: null,
    adminUids: [],
    admins: [],
    channels: [
      {
        id: 'ch-plaza',
        serverName: 'One.base 공식',
        name: '자유-광장',
        kind: 'public',
        description: '모든 멤버가 자유롭게 이야기를 나누는 기본 채널입니다.',
        pinned: true,
        favorite: true,
        createdBy: 'system',
      },
      {
        id: 'ch-games',
        serverName: 'One.base 공식',
        name: '게임-라운지',
        kind: 'public',
        description: 'Game Center 공략과 기록 경쟁을 공유하세요.',
        createdBy: 'system',
      },
      {
        id: 'ch-creators',
        serverName: '크리에이터 허브',
        name: '제작자-스튜디오',
        kind: 'public',
        description: 'HTML5 게임, Minecraft 애드온, 리소스팩 제작 토론방입니다.',
        createdBy: 'system',
      },
      {
        id: 'ch-team',
        serverName: '크리에이터 허브',
        name: '프로젝트-협업',
        kind: 'group',
        description: '소규모 그룹 작업 및 파일 공유 전용 채널입니다.',
        createdBy: 'system',
      },
    ],
    messages: [
      {
        id: 'msg-welcome-1',
        channelId: 'ch-plaza',
        senderId: 'system',
        senderName: 'One.base 안내',
        content: 'One.base 통합 플랫폼에 오신 것을 환영합니다. Everything Starts Here.',
        reactions: { '👍': ['system'] },
        createdAt: now,
      },
      {
        id: 'msg-welcome-2',
        channelId: 'ch-games',
        senderId: 'system',
        senderName: 'One.base 안내',
        content: 'Game Center에서 큐브 매치와 옵시디언 드리프트를 실행하고 점수를 기록해 보세요.',
        reactions: {},
        createdAt: now,
      },
    ],
    games: [
      {
        id: 'game-cube-match',
        title: '모노 큐브 시프트',
        genre: '퍼즐',
        description: '빛나는 타일 패턴을 제한 횟수 안에 모두 일치시키는 미니멀 전략 퍼즐입니다.',
        creatorName: 'One.base Studio',
        creatorId: 'system',
        version: '1.2.0',
        thumbnail: '/src/assets/images/onebase_game_arcade_1797854531650.jpg',
        builtinType: 'cube_match',
        plays: 142,
        favorites: 38,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'game-obsidian-drift',
        title: '옵시디언 드리프트',
        genre: '레이싱',
        description: '어두운 협곡 레일 위에서 장애물을 피하고 에너지를 수집하는 고속 글라이더 게임입니다.',
        creatorName: 'One.base Studio',
        creatorId: 'system',
        version: '1.0.4',
        thumbnail: '/src/assets/images/onebase_game_drift_1797854530618.jpg',
        builtinType: 'obsidian_drift',
        plays: 218,
        favorites: 64,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'game-signal-grid',
        title: '시그널 그리드',
        genre: '아케이드',
        description: '순간적으로 점등되는 좌표 노드를 빠르게 기억해 입력하는 집중력 테스트 게임입니다.',
        creatorName: 'One.base Studio',
        creatorId: 'system',
        version: '1.1.0',
        thumbnail: '/src/assets/images/onebase_hero_backdrop_1797854529294.jpg',
        builtinType: 'signal_grid',
        plays: 97,
        favorites: 21,
        createdAt: now,
        updatedAt: now,
      },
    ],
    downloadCategories: [
      '일반 파일',
      '사진',
      '동영상',
      '문서',
      '웹게임',
      '프로그램',
      'Minecraft 리소스팩',
      'Minecraft 행동팩',
    ],
    downloads: [
      {
        id: 'dl-obsidian-ui-kit',
        name: 'One.base 크리에이터 템플릿 팩',
        category: '프로그램',
        description: 'One.base Game Center에 바로 등록할 수 있는 HTML5 샌드박스 스타터 템플릿입니다. 다운로드 코드로 보호됩니다.',
        usage: '다운로드 코드 인증 후 받은 템플릿을 수정해 사용자 게임으로 업로드하세요.',
        installGuide: '다운로드 코드 예시: 제작자에게 발급받은 코드를 입력하세요.',
        version: '1.0.2',
        changelog: '모바일 터치 조작 예제 포함',
        fileSizeLabel: '2.6 MB',
        creatorName: 'One.base Lab',
        creatorId: 'system',
        previewImage: '/src/assets/images/onebase_hero_backdrop_1797854529294.jpg',
        tags: ['템플릿', 'HTML5', '개발'],
        mode: 'code',
        codeHash: hashSecret('BASE2026'),
        payloadUrl: 'https://example.com/downloads/onebase-creator-kit-v1.0.2.zip',
        fileName: 'onebase-creator-kit-v1.0.2.txt',
        downloads: 41,
        likes: 17,
        createdAt: now,
        updatedAt: now,
      },
    ],
    downloadComments: {
      'dl-obsidian-ui-kit': [
        {
          id: 'c-1',
          author: '민준',
          text: '샌드박스 게임 시작 템플릿으로 구성이 깔끔합니다.',
          createdAt: now,
        },
      ],
    },
    events: [
      {
        id: 'ev-launch-season',
        title: 'One.base 론칭 시즌 챌린지',
        description: '커뮤니티 게시글 작성, 게임 플레이, 일일 출석을 완료하고 한정 시즌 배지와 포인트를 획득하세요.',
        image: '/src/assets/images/onebase_event_season_1797854532023.jpg',
        startAt: now,
        endAt: futureDate,
        condition: '기간 내 출석 및 플랫폼 활동 3회 완료',
        rewardPoints: 500,
        rewardBadge: '파운더 배지',
        goalCount: 3,
        status: '진행 중',
        notice: '보상 지급은 서버 검증을 거쳐 즉시 포인트 내역에 기록됩니다.',
        participants: {},
      },
    ],
    shopItems: [
      {
        id: 'shop-theme-bronze',
        name: '브론즈 시그니처 테마',
        description: '프로필과 개인 포털에 적용할 수 있는 웜 브론즈 다크 포인트 테마입니다.',
        category: '테마',
        price: 300,
        stock: 99,
        limitPerUser: 1,
        previewStyle: 'from-[#2A2218] via-[#171512] to-[#0E0F12]',
        deliveryType: '계정 즉시 지급',
        active: true,
      },
      {
        id: 'shop-badge-architect',
        name: '아키텍트 인증 배지',
        description: '프로필과 커뮤니티 글 작성자 영역에 표시되는 전용 배지입니다.',
        category: '배지',
        price: 200,
        stock: 150,
        limitPerUser: 1,
        previewStyle: 'from-[#202630] via-[#14171D] to-[#0D0F13]',
        deliveryType: '계정 즉시 지급',
        active: true,
      },
      {
        id: 'shop-title-pioneer',
        name: '칭호: 선구자',
        description: 'One.base 초기 여정을 함께한 멤버를 위한 전용 프로필 칭호입니다.',
        category: '칭호',
        price: 150,
        stock: 200,
        limitPerUser: 1,
        previewStyle: 'from-[#252126] via-[#171519] to-[#0D0D10]',
        deliveryType: '계정 즉시 지급',
        active: true,
      },
      {
        id: 'shop-widget-focus',
        name: '대시보드 집중 위젯',
        description: '개인 대시보드와 포털에 추가할 수 있는 미니멀 타이머·메모 확장 위젯입니다.',
        category: '위젯',
        price: 250,
        stock: 80,
        limitPerUser: 1,
        previewStyle: 'from-[#1B2428] via-[#12161A] to-[#0C0E11]',
        deliveryType: '계정 즉시 지급',
        active: true,
      },
    ],
    wallets: {},
    transactions: [],
    usedIdempotencyKeys: [],
    notices: [
      {
        id: 'notice-1',
        title: 'One.base 통합 플랫폼 오픈 안내',
        body: '기존 One.place 명칭이 모두 One.base로 통합되었습니다. 채팅, 게임, 다운로드, 클라우드, AI, 포털 기능을 하나의 계정으로 이용하세요.',
        createdBy: 'One.base 운영팀',
        createdAt: now,
      },
    ],
    auditLogs: [],
    security: {
      lockdown: false,
      lockdownReason: '',
      lockdownAt: null,
      blockedIps: [],
      allowedIps: [],
      rateLimitPerMin: 180,
      requestCount: 0,
      errorCount: 0,
      blockedCount: 0,
      events: [
        {
          id: 'sec-init',
          severity: 'info',
          category: 'system',
          ip: '127.0.0.1',
          path: '/api/health',
          message: 'One.base 보안 미들웨어 및 요청 속도 제한기가 초기화되었습니다.',
          blocked: false,
          createdAt: now,
        },
      ],
      lastBackupAt: null,
    },
  };
}

let cachedStore: OnebaseStore | null = null;

export function getStore(): OnebaseStore {
  if (cachedStore) return cachedStore;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      cachedStore = JSON.parse(raw) as OnebaseStore;
      // Ensure downloadCategories exists and remove deprecated Minecraft 애드온 / Minecraft 맵
      const removedCats = ['Minecraft 애드온', 'Minecraft 맵'];
      if (!Array.isArray(cachedStore.downloadCategories) || cachedStore.downloadCategories.length === 0) {
        cachedStore.downloadCategories = [
          '일반 파일',
          '사진',
          '동영상',
          '문서',
          '웹게임',
          '프로그램',
          'Minecraft 리소스팩',
          'Minecraft 행동팩',
        ];
        saveStore();
      } else {
        const cleaned = cachedStore.downloadCategories.filter((c) => !removedCats.includes(c));
        if (cleaned.length !== cachedStore.downloadCategories.length) {
          cachedStore.downloadCategories = cleaned;
          saveStore();
        }
      }
      const beforeDl = cachedStore.downloads.length;
      cachedStore.downloads = cachedStore.downloads.filter((d) => !removedCats.includes(d.category));
      if (cachedStore.downloads.length !== beforeDl) {
        saveStore();
      }
      return cachedStore;
    }
  } catch (err) {
    console.error('Failed to read store, initializing clean store:', err);
  }
  cachedStore = createInitialStore();
  saveStore();
  return cachedStore;
}

export function saveStore(): void {
  if (!cachedStore) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(cachedStore, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.error('Failed to persist store:', err);
  }
}

export function ensureWallet(uid: string, displayName = '멤버'): WalletAccount {
  const store = getStore();
  if (!store.wallets[uid]) {
    store.wallets[uid] = {
      uid,
      displayName,
      points: 300,
      xp: 0,
      level: 1,
      inventory: [],
      badges: [],
      friends: [],
      status: 'active',
      activity: [
        {
          id: crypto.randomUUID(),
          text: 'One.base 계정이 초기화되었습니다. 신규 가입 환영 300P 지급.',
          createdAt: new Date().toISOString(),
        },
      ],
    };
    saveStore();
  }
  return store.wallets[uid];
}

export function grantPoints(
  uid: string,
  displayName: string,
  amount: number,
  reason: string,
  type: PointTx['type'] = 'earn',
  idempotencyKey?: string,
  itemId?: string,
): { wallet: WalletAccount; tx: PointTx } {
  const store = getStore();
  const wallet = ensureWallet(uid, displayName);
  wallet.displayName = displayName || wallet.displayName;
  wallet.points = Math.max(0, wallet.points + amount);
  if (amount > 0 && type === 'earn') {
    wallet.xp += amount;
    wallet.level = Math.max(1, Math.floor(wallet.xp / 250) + 1);
  }
  const tx: PointTx = {
    id: crypto.randomUUID(),
    uid,
    amount,
    type,
    reason,
    idempotencyKey,
    itemId,
    createdAt: new Date().toISOString(),
  };
  store.transactions.unshift(tx);
  if (store.transactions.length > 500) store.transactions.length = 500;
  wallet.activity.unshift({
    id: crypto.randomUUID(),
    text: `${reason} (${amount >= 0 ? `+${amount}` : amount}P)`,
    createdAt: tx.createdAt,
  });
  if (wallet.activity.length > 40) wallet.activity.length = 40;
  if (idempotencyKey) {
    store.usedIdempotencyKeys.push(idempotencyKey);
    if (store.usedIdempotencyKeys.length > 1000) store.usedIdempotencyKeys.shift();
  }
  saveStore();
  return { wallet, tx };
}

export function logSecurityEvent(
  severity: SecurityEvent['severity'],
  category: string,
  ip: string,
  reqPath: string,
  message: string,
  blocked = false,
): void {
  const store = getStore();
  store.security.events.unshift({
    id: crypto.randomUUID(),
    severity,
    category,
    ip,
    path: reqPath,
    message,
    blocked,
    createdAt: new Date().toISOString(),
  });
  if (store.security.events.length > 300) store.security.events.length = 300;
  if (blocked) store.security.blockedCount += 1;
}

export function logAudit(
  actorId: string,
  actorEmail: string,
  action: string,
  target: string,
  detail: string,
): void {
  const store = getStore();
  store.auditLogs.unshift({
    id: crypto.randomUUID(),
    actorId,
    actorEmail,
    action,
    target,
    detail,
    createdAt: new Date().toISOString(),
  });
  if (store.auditLogs.length > 500) store.auditLogs.length = 500;
  saveStore();
}
