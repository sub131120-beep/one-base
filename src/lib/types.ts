export type ModuleId =
  | 'dashboard'
  | 'launcher'
  | 'chat'
  | 'games'
  | 'downloads'
  | 'cloud'
  | 'world'
  | 'events'
  | 'community'
  | 'shop'
  | 'links'
  | 'portal'
  | 'profile'
  | 'admin'
  | 'security'
  | 'settings';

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
  sourceKind?: 'single_html' | 'zip_bundle';
  fileName?: string;
  isFirestoreGame?: boolean;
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
  isFirestoreItem?: boolean;
}

export interface NoticeItem {
  id: string;
  title: string;
  body: string;
  createdBy: string;
  createdAt: string;
}

export interface DashboardWidgetConfig {
  id: string;
  label: string;
  visible: boolean;
  size: 'normal' | 'wide';
}

export interface UserPortalBlock {
  id: string;
  kind: 'intro' | 'link' | 'game' | 'content' | 'image';
  title: string;
  body: string;
  href?: string;
}

export function safeUrl(url?: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function formatKoreanDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  adminToken?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (adminToken) {
    headers.Authorization = `Bearer ${adminToken}`;
  }
  const res = await fetch(path, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('이 기능은 백엔드 서버 연결이 필요합니다.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `요청 실패 (${res.status})`);
  }
  return data as T;
}
