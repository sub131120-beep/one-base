import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import {
  Check,
  Copy,
  Edit3,
  Hash,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  Paperclip,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  Square,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ChatAttachmentView } from '../components/ChatAttachmentView';
import {
  deleteChatFileFromFirestore,
  detectAttachmentKind,
  formatDuration,
  formatFileSize,
  MAX_CHAT_FILE_BYTES,
  MAX_VOICE_SECONDS,
  pickVoiceMimeType,
  uploadChatFileToFirestore,
  validateChatFileName,
  voiceExtensionForMime,
  type ChatAttachmentKind,
} from '../lib/chatMedia';
import { db } from '../lib/firebase';

interface ChatModuleProps {
  userId: string;
  userName: string;
  isSignedIn: boolean;
  isAdmin?: boolean;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

interface FsChannel {
  id: string;
  serverName: string;
  name: string;
  kind: 'public' | 'private' | 'group' | 'dm';
  description: string;
  createdBy: string;
  createdByName: string;
  memberIds: string[];
  pinned?: boolean;
  favorite?: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface FsMessage {
  id: string;
  channelId: string;
  senderId: string;
  senderName: string;
  content: string;
  replyToId?: string;
  replyPreview?: string;
  attachmentId?: string;
  attachmentName?: string;
  attachmentType?: ChatAttachmentKind;
  attachmentMime?: string;
  attachmentSize?: number;
  attachmentChunks?: number;
  attachmentDurationSec?: number;
  reactions: Record<string, string[]>;
  edited?: boolean;
  deleted?: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface FsPresence {
  uid: string;
  name: string;
  channelId: string;
  online: boolean;
  updatedAt?: Timestamp | null;
}

interface FsFriend {
  friendUid: string;
  friendName: string;
}

interface PendingAttachment {
  blob: Blob;
  name: string;
  mimeType: string;
  kind: ChatAttachmentKind;
  sizeBytes: number;
  durationSec?: number;
  previewUrl: string;
}

interface LocalChannelPrefs {
  pinned: string[];
  favorite: string[];
}

const REACTIONS = ['👍', '❤️', '🔥', '✅'];
const DEFAULT_CHANNELS: {
  id: string;
  serverName: string;
  name: string;
  kind: 'public' | 'group';
  description: string;
}[] = [
  { id: 'ch-notice', serverName: 'One.base 공식', name: '공지사항', kind: 'public', description: 'One.base 주요 소식과 안내를 확인하세요.' },
  { id: 'ch-plaza', serverName: 'One.base 공식', name: '자유 광장', kind: 'public', description: '누구나 실시간으로 대화를 나누는 열린 광장입니다.' },
  { id: 'ch-creator', serverName: 'One.base 공식', name: '개발·창작', kind: 'public', description: '작품, 자료, 아이디어, 파일을 자유롭게 공유하세요.' },
  { id: 'ch-games', serverName: 'One.base 공식', name: '게임 라운지', kind: 'group', description: '게임 점수 인증과 공략 이야기를 나누는 공간입니다.' },
];

function formatFsDate(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '방금 전';
  return ts.toDate().toLocaleString('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function describeChatError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return '권한이 없습니다. 로그인 상태를 확인한 뒤 다시 시도해 주세요.';
  }
  if (raw.includes('Quota exceeded')) {
    return 'Firestore 무료 일일 사용 한도를 초과했습니다. 내일 초기화 후 다시 시도해 주세요.';
  }
  return raw || fallback;
}

function loadPrefs(uid: string): LocalChannelPrefs {
  try {
    const raw = localStorage.getItem(`onebase_chat_prefs_${uid}`);
    if (!raw) return { pinned: [], favorite: [] };
    const parsed = JSON.parse(raw) as Partial<LocalChannelPrefs>;
    return {
      pinned: Array.isArray(parsed.pinned) ? parsed.pinned : [],
      favorite: Array.isArray(parsed.favorite) ? parsed.favorite : [],
    };
  } catch {
    return { pinned: [], favorite: [] };
  }
}

export const ChatModule: React.FC<ChatModuleProps> = ({
  userId,
  userName,
  isSignedIn,
  isAdmin = false,
  onOpenAuth,
  onNotify,
}) => {
  const [publicChannels, setPublicChannels] = useState<FsChannel[]>([]);
  const [privateChannels, setPrivateChannels] = useState<FsChannel[]>([]);
  const [channelsLoaded, setChannelsLoaded] = useState(false);
  const [activeChannelId, setActiveChannelId] = useState('ch-plaza');
  const [messages, setMessages] = useState<FsMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [presence, setPresence] = useState<FsPresence[]>([]);
  const [friends, setFriends] = useState<FsFriend[]>([]);
  const [prefs, setPrefs] = useState<LocalChannelPrefs>(() => loadPrefs(userId));

  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<FsMessage | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [bootstrapping, setBootstrapping] = useState(false);

  const [showNewChannel, setShowNewChannel] = useState(false);
  const [newChName, setNewChName] = useState('');
  const [newChServer, setNewChServer] = useState('내 서버');
  const [newChKind, setNewChKind] = useState<FsChannel['kind']>('public');
  const [newChDesc, setNewChDesc] = useState('');

  const [showMembers, setShowMembers] = useState(false);
  const [inviteUid, setInviteUid] = useState('');
  const [confirmDeleteChannelId, setConfirmDeleteChannelId] = useState<string | null>(null);

  const [friendUidInput, setFriendUidInput] = useState('');
  const [friendNameInput, setFriendNameInput] = useState('');
  const [copiedId, setCopiedId] = useState(false);

  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartRef = useRef<number>(0);
  const recordCancelledRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPrefs(loadPrefs(userId));
  }, [userId]);

  const savePrefs = (next: LocalChannelPrefs) => {
    setPrefs(next);
    try {
      localStorage.setItem(`onebase_chat_prefs_${userId}`, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  // Merge public & private channels cleanly
  const channels = useMemo(() => {
    const map = new Map<string, FsChannel>();
    for (const c of [...publicChannels, ...privateChannels]) {
      map.set(c.id, c);
    }
    return Array.from(map.values()).sort((a, b) => {
      const ap = prefs.pinned.includes(a.id) ? 0 : 1;
      const bp = prefs.pinned.includes(b.id) ? 0 : 1;
      if (ap !== bp) return ap - bp;
      const s = a.serverName.localeCompare(b.serverName, 'ko');
      if (s !== 0) return s;
      return a.name.localeCompare(b.name, 'ko');
    });
  }, [publicChannels, privateChannels, prefs.pinned]);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) || channels[0] || null,
    [channels, activeChannelId],
  );

  // Sync activeChannelId if deleted or initially loading
  useEffect(() => {
    if (channels.length > 0 && !channels.some((c) => c.id === activeChannelId)) {
      setActiveChannelId(channels[0].id);
    }
  }, [channels, activeChannelId]);

  // 1. Real-time public & group channels listener
  useEffect(() => {
    const q = query(
      collection(db, 'chatChannels'),
      where('kind', 'in', ['public', 'group']),
      limit(50),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setPublicChannels(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FsChannel, 'id'>) })));
        setChannelsLoaded(true);
      },
      (err) => {
        setChannelsLoaded(true);
        console.error('chatChannels public listener error:', err);
      },
    );
    return () => unsub();
  }, []);

  // 2. Real-time private & DM channels listener (signed-in members only)
  useEffect(() => {
    if (!isSignedIn || userId === 'guest') {
      setPrivateChannels([]);
      return;
    }
    const q = query(
      collection(db, 'chatChannels'),
      where('memberIds', 'array-contains', userId),
      limit(50),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setPrivateChannels(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FsChannel, 'id'>) })));
      },
      (err) => {
        console.error('chatChannels private listener error:', err);
      },
    );
    return () => unsub();
  }, [isSignedIn, userId]);

  // 3. Real-time messages listener for the active channel (bounded latest 60)
  useEffect(() => {
    if (!activeChannel?.id) {
      setMessages([]);
      return;
    }
    setMessagesLoading(true);
    const q = query(
      collection(db, 'chatChannels', activeChannel.id, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(60),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<FsMessage, 'id'>) }))
          .reverse();
        setMessages(list);
        setMessagesLoading(false);
      },
      (err) => {
        setMessagesLoading(false);
        onNotify(describeChatError(err, '메시지를 불러오지 못했습니다.'));
      },
    );
    return () => unsub();
  }, [activeChannel?.id]);

  // 4. Real-time online presence listener (filter stale > 10 min)
  useEffect(() => {
    const q = query(collection(db, 'chatPresence'), where('online', '==', true), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const cutoff = Date.now() - 10 * 60 * 1000;
        const list = snap.docs
          .map((d) => d.data() as FsPresence)
          .filter((p) => {
            if (!p.updatedAt || typeof p.updatedAt.toMillis !== 'function') return true;
            return p.updatedAt.toMillis() >= cutoff;
          });
        setPresence(list);
      },
      () => {},
    );
    return () => unsub();
  }, []);

  // Update own presence on mount, channel switch, focus/visibility, and unmount
  useEffect(() => {
    if (!isSignedIn || userId === 'guest') return;
    const chId = activeChannel?.id || 'ch-plaza';
    const presRef = doc(db, 'chatPresence', userId);

    const writePresence = (online: boolean) => {
      setDoc(
        presRef,
        {
          uid: userId,
          name: (userName || '멤버').slice(0, 40),
          channelId: chId,
          online,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      ).catch(() => {});
    };

    writePresence(true);
    const onVisibility = () => {
      writePresence(document.visibilityState === 'visible');
    };
    const onUnload = () => {
      writePresence(false);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onUnload);
      writePresence(false);
    };
  }, [isSignedIn, userId, userName, activeChannel?.id]);

  // 5. Real-time persisted friends list listener
  useEffect(() => {
    if (!isSignedIn || userId === 'guest') {
      setFriends([]);
      return;
    }
    const q = query(collection(db, 'userFriends', userId, 'list'), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setFriends(
          snap.docs.map((d) => ({
            friendUid: String(d.data().friendUid || d.id),
            friendName: String(d.data().friendName || '멤버'),
          })),
        );
      },
      () => {},
    );
    return () => unsub();
  }, [isSignedIn, userId]);

  // Clean up object URLs and microphone on unmount
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (pendingAttachment?.previewUrl) {
      const u = pendingAttachment.previewUrl;
      return () => URL.revokeObjectURL(u);
    }
  }, [pendingAttachment]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeChannel?.id]);

  const handleBootstrapDefaultChannels = async () => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    setBootstrapping(true);
    try {
      let createdCount = 0;
      for (const ch of DEFAULT_CHANNELS) {
        const ref = doc(db, 'chatChannels', ch.id);
        const snap = await getDoc(ref).catch(() => null);
        if (snap?.exists()) continue;
        await setDoc(ref, {
          serverName: ch.serverName,
          name: ch.name,
          kind: ch.kind,
          description: ch.description,
          createdBy: userId,
          createdByName: (userName || '멤버').slice(0, 40),
          memberIds: [userId],
          pinned: ch.id === 'ch-notice',
          favorite: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        createdCount += 1;
      }
      setActiveChannelId('ch-plaza');
      onNotify(
        createdCount > 0
          ? `기본 실시간 채팅 채널 ${createdCount}개가 생성되었습니다.`
          : '기본 채널이 이미 준비되어 있습니다.',
      );
    } catch (err) {
      onNotify(describeChatError(err, '기본 채널 생성 실패'));
    } finally {
      setBootstrapping(false);
    }
  };

  const handleFileSelected = (file: File | undefined) => {
    if (!file) return;
    const nameCheck = validateChatFileName(file.name);
    if (!nameCheck.ok) {
      onNotify(nameCheck.reason || '허용되지 않는 파일 형식입니다.');
      return;
    }
    const kind = detectAttachmentKind(file.type || '', file.name);
    // Allow larger raw images since they get compressed to WebP before upload
    const preLimit = kind === 'image' ? 12 * 1024 * 1024 : MAX_CHAT_FILE_BYTES;
    if (file.size > preLimit) {
      onNotify(
        kind === 'image'
          ? '이미지는 최대 12MB(압축 후 3.5MB)까지 선택할 수 있습니다.'
          : `첨부 파일은 최대 ${formatFileSize(MAX_CHAT_FILE_BYTES)}까지 업로드할 수 있습니다.`,
      );
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    setPendingAttachment({
      blob: file,
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      kind,
      sizeBytes: file.size,
      previewUrl,
    });
  };

  const stopRecordingInternal = (cancel: boolean) => {
    recordCancelledRef.current = cancel;
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      setIsRecording(false);
      setRecordSeconds(0);
    }
  };

  const handleStartRecording = async () => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onNotify('이 브라우저에서는 음성 녹음을 지원하지 않습니다.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mime = pickVoiceMimeType();
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 })
        : new MediaRecorder(stream);

      recordChunksRef.current = [];
      recordCancelledRef.current = false;
      recordStartRef.current = Date.now();
      setRecordSeconds(0);
      setIsRecording(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mime || 'audio/webm';
        const durationSec = Math.min(
          MAX_VOICE_SECONDS,
          Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000)),
        );
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        setIsRecording(false);
        setRecordSeconds(0);

        if (recordCancelledRef.current || recordChunksRef.current.length === 0) {
          return;
        }
        const audioBlob = new Blob(recordChunksRef.current, { type: finalMime });
        if (audioBlob.size > MAX_CHAT_FILE_BYTES) {
          onNotify(`녹음 파일이 ${formatFileSize(MAX_CHAT_FILE_BYTES)} 한도를 초과했습니다.`);
          return;
        }
        const ext = voiceExtensionForMime(finalMime);
        const previewUrl = URL.createObjectURL(audioBlob);
        setPendingAttachment({
          blob: audioBlob,
          name: `voice-memo-${Date.now().toString().slice(-6)}.${ext}`,
          mimeType: finalMime,
          kind: 'voice',
          sizeBytes: audioBlob.size,
          durationSec,
          previewUrl,
        });
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);

      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordStartRef.current) / 1000);
        setRecordSeconds(elapsed);
        if (elapsed >= MAX_VOICE_SECONDS) {
          stopRecordingInternal(false);
        }
      }, 250);
    } catch (err) {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      setIsRecording(false);
      onNotify(
        err instanceof Error && err.name === 'NotAllowedError'
          ? '마이크 권한이 차단되었습니다. 브라우저 주소창에서 마이크 허용 후 다시 시도해 주세요.'
          : '마이크를 시작할 수 없습니다. 마이크 연결 상태를 확인해 주세요.',
      );
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    if (!activeChannel) {
      onNotify('먼저 채널을 선택하거나 생성해 주세요.');
      return;
    }
    if (isRecording) {
      onNotify('녹음을 먼저 완료하거나 취소해 주세요.');
      return;
    }
    const content = draft.trim();
    if (!content && !pendingAttachment) return;

    setSending(true);
    setUploadStatus('');
    let uploadedId: string | undefined;
    let uploadedChunks: number | undefined;

    try {
      let attachmentFields: Record<string, unknown> = {};
      if (pendingAttachment) {
        setUploadStatus('첨부 파일 업로드 준비 중...');
        const uploaded = await uploadChatFileToFirestore({
          channelId: activeChannel.id,
          ownerId: userId,
          blob: pendingAttachment.blob,
          name: pendingAttachment.name,
          mimeType: pendingAttachment.mimeType,
          kind: pendingAttachment.kind,
          durationSec: pendingAttachment.durationSec,
          onProgress: (done, total) => setUploadStatus(`파일 업로드 중... (${done}/${total})`),
        });
        uploadedId = uploaded.id;
        uploadedChunks = uploaded.chunkCount;
        attachmentFields = {
          attachmentId: uploaded.id,
          attachmentName: uploaded.name,
          attachmentType: uploaded.kind,
          attachmentMime: uploaded.mimeType,
          attachmentSize: uploaded.sizeBytes,
          attachmentChunks: uploaded.chunkCount,
          ...(typeof uploaded.durationSec === 'number'
            ? { attachmentDurationSec: uploaded.durationSec }
            : {}),
        };
      }

      const fallbackText = pendingAttachment
        ? pendingAttachment.kind === 'voice'
          ? '음성 메시지를 보냈습니다.'
          : pendingAttachment.kind === 'image'
            ? '이미지를 보냈습니다.'
            : pendingAttachment.kind === 'video'
              ? '동영상을 보냈습니다.'
              : `파일 첨부: ${pendingAttachment.name.slice(0, 100)}`
        : '';

      const payload: Record<string, unknown> = {
        channelId: activeChannel.id,
        senderId: userId,
        senderName: (userName || '멤버').slice(0, 40),
        content: (content || fallbackText).slice(0, 1500),
        reactions: {},
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        ...attachmentFields,
      };
      if (replyTo) {
        payload.replyToId = replyTo.id;
        payload.replyPreview = `${replyTo.senderName}: ${replyTo.content}`.slice(0, 120);
      }

      await addDoc(collection(db, 'chatChannels', activeChannel.id, 'messages'), payload);
      setDraft('');
      setReplyTo(null);
      setPendingAttachment(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      if (uploadedId) {
        await deleteChatFileFromFirestore(uploadedId, uploadedChunks).catch(() => {});
      }
      onNotify(describeChatError(err, '메시지 전송 실패'));
    } finally {
      setSending(false);
      setUploadStatus('');
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    if (!newChName.trim()) return;
    try {
      const ref = await addDoc(collection(db, 'chatChannels'), {
        serverName: (newChServer.trim() || '내 서버').slice(0, 40),
        name: newChName.trim().slice(0, 40),
        kind: newChKind,
        description: (newChDesc.trim() || `${userName}님이 만든 채널`).slice(0, 160),
        createdBy: userId,
        createdByName: (userName || '멤버').slice(0, 40),
        memberIds: [userId],
        pinned: false,
        favorite: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setActiveChannelId(ref.id);
      setNewChName('');
      setNewChDesc('');
      setShowNewChannel(false);
      onNotify('새 실시간 채널이 생성되었습니다.');
    } catch (err) {
      onNotify(describeChatError(err, '채널 생성 실패'));
    }
  };

  const handleDeleteChannel = async (ch: FsChannel) => {
    try {
      await deleteDoc(doc(db, 'chatChannels', ch.id));
      setConfirmDeleteChannelId(null);
      onNotify('채널이 삭제되었습니다.');
    } catch (err) {
      onNotify(describeChatError(err, '채널 삭제 실패'));
    }
  };

  const handleTogglePref = (id: string, field: 'pinned' | 'favorite') => {
    const list = prefs[field];
    const nextList = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    savePrefs({ ...prefs, [field]: nextList });
  };

  const handleEditSave = async (msg: FsMessage) => {
    if (!activeChannel || !editDraft.trim()) return;
    try {
      await updateDoc(doc(db, 'chatChannels', activeChannel.id, 'messages', msg.id), {
        content: editDraft.trim().slice(0, 1500),
        edited: true,
        updatedAt: serverTimestamp(),
      });
      setEditingId(null);
      setEditDraft('');
    } catch (err) {
      onNotify(describeChatError(err, '메시지 수정 실패'));
    }
  };

  const handleDeleteMessage = async (msg: FsMessage) => {
    if (!activeChannel) return;
    try {
      await updateDoc(doc(db, 'chatChannels', activeChannel.id, 'messages', msg.id), {
        content: '삭제된 메시지입니다.',
        deleted: true,
        attachmentId: deleteField(),
        attachmentName: deleteField(),
        attachmentType: deleteField(),
        attachmentMime: deleteField(),
        attachmentSize: deleteField(),
        attachmentChunks: deleteField(),
        attachmentDurationSec: deleteField(),
        updatedAt: serverTimestamp(),
      });
      if (msg.attachmentId) {
        await deleteChatFileFromFirestore(msg.attachmentId, msg.attachmentChunks).catch(() => {});
      }
      onNotify('메시지가 삭제되었습니다.');
    } catch (err) {
      onNotify(describeChatError(err, '메시지 삭제 실패'));
    }
  };

  const handleReact = async (msg: FsMessage, emoji: string) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    if (!activeChannel) return;
    const current = msg.reactions || {};
    const list = Array.isArray(current[emoji]) ? current[emoji] : [];
    const nextList = list.includes(userId) ? list.filter((u) => u !== userId) : [...list, userId];
    const nextReactions: Record<string, string[]> = { ...current };
    if (nextList.length === 0) {
      delete nextReactions[emoji];
    } else {
      nextReactions[emoji] = nextList.slice(0, 50);
    }
    try {
      await updateDoc(doc(db, 'chatChannels', activeChannel.id, 'messages', msg.id), {
        reactions: nextReactions,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      onNotify(describeChatError(err, '반응 등록 실패'));
    }
  };

  const handleInviteMember = async (targetUid: string) => {
    const clean = targetUid.trim();
    if (!activeChannel || !clean) return;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(clean)) {
      onNotify('올바른 사용자 ID 형식이 아닙니다.');
      return;
    }
    try {
      await updateDoc(doc(db, 'chatChannels', activeChannel.id), {
        memberIds: arrayUnion(clean),
        updatedAt: serverTimestamp(),
      });
      setInviteUid('');
      onNotify('멤버를 채널에 초대했습니다.');
    } catch (err) {
      onNotify(describeChatError(err, '멤버 초대 실패'));
    }
  };

  const handleRemoveMember = async (targetUid: string) => {
    if (!activeChannel || targetUid === activeChannel.createdBy) return;
    try {
      await updateDoc(doc(db, 'chatChannels', activeChannel.id), {
        memberIds: arrayRemove(targetUid),
        updatedAt: serverTimestamp(),
      });
      onNotify('멤버를 내보냈습니다.');
    } catch (err) {
      onNotify(describeChatError(err, '멤버 제거 실패'));
    }
  };

  const handleAddFriend = async (uid: string, name: string) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    const cleanUid = uid.trim();
    const cleanName = name.trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanUid)) {
      onNotify('올바른 친구 ID 형식을 입력해 주세요.');
      return;
    }
    if (cleanUid === userId) {
      onNotify('본인은 친구로 추가할 수 없습니다.');
      return;
    }
    try {
      const friendRef = doc(db, 'userFriends', userId, 'list', cleanUid);
      const existingSnap = await getDoc(friendRef);
      const safeName = (cleanName || '멤버').slice(0, 40);
      if (existingSnap.exists()) {
        await updateDoc(friendRef, { friendName: safeName });
      } else {
        await setDoc(friendRef, {
          ownerId: userId,
          friendUid: cleanUid,
          friendName: safeName,
          createdAt: serverTimestamp(),
        });
      }
      setFriendUidInput('');
      setFriendNameInput('');
      onNotify(existingSnap.exists() ? '친구 정보가 업데이트되었습니다.' : '친구가 저장되었습니다.');
    } catch (err) {
      onNotify(describeChatError(err, '친구 추가 실패'));
    }
  };

  const handleRemoveFriend = async (friendUid: string) => {
    try {
      await deleteDoc(doc(db, 'userFriends', userId, 'list', friendUid));
      onNotify('친구를 삭제했습니다.');
    } catch (err) {
      onNotify(describeChatError(err, '친구 삭제 실패'));
    }
  };

  const handleStartDm = async (friend: FsFriend) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    const existing = privateChannels.find(
      (c) =>
        c.kind === 'dm' &&
        c.memberIds.includes(userId) &&
        c.memberIds.includes(friend.friendUid),
    );
    if (existing) {
      setActiveChannelId(existing.id);
      return;
    }
    try {
      const ref = await addDoc(collection(db, 'chatChannels'), {
        serverName: '1:1 대화',
        name: `${userName} · ${friend.friendName}`.slice(0, 40),
        kind: 'dm',
        description: '초대된 두 사람만 볼 수 있는 비공개 1:1 대화방입니다.',
        createdBy: userId,
        createdByName: (userName || '멤버').slice(0, 40),
        memberIds: [userId, friend.friendUid],
        pinned: false,
        favorite: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setActiveChannelId(ref.id);
      onNotify(`${friend.friendName}님과의 비공개 대화방을 열었습니다.`);
    } catch (err) {
      onNotify(describeChatError(err, '1:1 대화방 생성 실패'));
    }
  };

  const handleCopyMyId = () => {
    if (!isSignedIn) return;
    navigator.clipboard?.writeText(userId).catch(() => {});
    setCopiedId(true);
    onNotify('내 채팅 ID를 복사했습니다. 친구에게 전달해 보세요.');
    setTimeout(() => setCopiedId(false), 2000);
  };

  const filteredMessages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q) ||
        (m.attachmentName || '').toLowerCase().includes(q),
    );
  }, [messages, search]);

  const groupedServers = channels.reduce<Record<string, FsChannel[]>>((acc, ch) => {
    (acc[ch.serverName] ||= []).push(ch);
    return acc;
  }, {});

  const canManageChannel =
    Boolean(activeChannel) && (activeChannel?.createdBy === userId || isAdmin);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[264px_1fr_240px] gap-4 min-h-[660px]">
      {/* Left: Servers & Channels */}
      <aside className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">One.base Chat</h2>
            <p className="text-[11px] text-[#4F46E5]">Firestore 실시간 동기화</p>
          </div>
          <button
            onClick={() => (isSignedIn ? setShowNewChannel((v) => !v) : onOpenAuth())}
            className="p-1.5 rounded-lg text-[#334155] hover:text-[#0F172A] hover:bg-[#EEF2F7]"
            title="채널 만들기"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {showNewChannel && (
          <form onSubmit={handleCreateChannel} className="space-y-2 pb-3 border-b border-[#E2E8F0]">
            <input
              value={newChServer}
              onChange={(e) => setNewChServer(e.target.value)}
              placeholder="서버 이름"
              className="w-full px-3 py-1.5 text-xs bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
            <input
              value={newChName}
              onChange={(e) => setNewChName(e.target.value)}
              placeholder="채널 이름"
              required
              className="w-full px-3 py-1.5 text-xs bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
            <input
              value={newChDesc}
              onChange={(e) => setNewChDesc(e.target.value)}
              placeholder="채널 설명 (선택)"
              className="w-full px-3 py-1.5 text-xs bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
            <select
              value={newChKind}
              onChange={(e) => setNewChKind(e.target.value as FsChannel['kind'])}
              className="w-full px-3 py-1.5 text-xs bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            >
              <option value="public">공개 채널</option>
              <option value="group">그룹 채팅 (공개)</option>
              <option value="private">비공개 채널 (초대 전용)</option>
              <option value="dm">1:1 대화 (초대 전용)</option>
            </select>
            <button
              type="submit"
              className="w-full py-1.5 text-xs font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA]"
            >
              채널 생성
            </button>
          </form>
        )}

        <div className="space-y-4 overflow-y-auto flex-1">
          {channelsLoaded && channels.length === 0 ? (
            <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-3 space-y-2.5 text-center">
              <p className="text-xs text-[#334155] leading-relaxed">
                아직 생성된 실시간 채널이 없습니다.
              </p>
              <button
                type="button"
                onClick={handleBootstrapDefaultChannels}
                disabled={bootstrapping}
                className="w-full py-2 text-xs font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] disabled:opacity-60"
              >
                {bootstrapping ? '채널 생성 중...' : '기본 채널 만들기'}
              </button>
            </div>
          ) : (
            Object.entries(groupedServers).map(([server, list]) => (
              <div key={server} className="space-y-1">
                <p className="text-xs text-[#64748B] px-2 pb-1">{server}</p>
                {list.map((ch) => {
                  const isPinned = prefs.pinned.includes(ch.id);
                  const isFav = prefs.favorite.includes(ch.id);
                  return (
                    <div
                      key={ch.id}
                      className={`flex items-center justify-between rounded-lg px-2 py-2 text-sm transition-colors ${
                        ch.id === activeChannel?.id
                          ? 'bg-[#EEF2F7] text-[#0F172A]'
                          : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                      }`}
                    >
                      <button
                        onClick={() => {
                          setActiveChannelId(ch.id);
                          setShowMembers(false);
                        }}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left"
                      >
                        {ch.kind === 'private' || ch.kind === 'dm' ? (
                          <Lock className="w-3.5 h-3.5 shrink-0 text-[#4F46E5]" />
                        ) : (
                          <Hash className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        )}
                        <span className="truncate">{ch.name}</span>
                      </button>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          onClick={() => handleTogglePref(ch.id, 'pinned')}
                          className={`p-1 rounded ${isPinned ? 'text-[#4F46E5]' : 'text-[#475569] hover:text-[#0F172A]'}`}
                          title="내 목록 상단 고정"
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => handleTogglePref(ch.id, 'favorite')}
                          className={`p-1 rounded ${isFav ? 'text-[#4F46E5]' : 'text-[#475569] hover:text-[#0F172A]'}`}
                          title="즐겨찾기"
                        >
                          <Star className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <p className="text-[11px] text-[#64748B] pt-2 border-t border-[#E9EEF6] leading-relaxed">
          파일·이미지·동영상·음성 메모는 최대 3.5MB까지 실제 저장·재생됩니다. 음성·영상 통화는 제외됩니다.
        </p>
      </aside>

      {/* Center: Messages */}
      <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-[#0F172A] truncate">
                {activeChannel?.name || '채널 선택'}
              </h3>
              {activeChannel && (activeChannel.kind === 'private' || activeChannel.kind === 'dm') && (
                <span className="inline-flex items-center gap-1 text-[11px] text-[#4F46E5]">
                  <Lock className="w-3 h-3" />
                  비공개 ({activeChannel.memberIds.length}명)
                </span>
              )}
            </div>
            <p className="text-xs text-[#475569] truncate">{activeChannel?.description}</p>
          </div>
          <div className="flex items-center gap-2">
            {canManageChannel && activeChannel && (
              <>
                <button
                  type="button"
                  onClick={() => setShowMembers((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F4F6FA] border border-[#CBD5E1] text-xs text-[#334155] hover:text-[#0F172A]"
                  title="멤버 초대 및 관리"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  멤버
                </button>
                {confirmDeleteChannelId === activeChannel.id ? (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleDeleteChannel(activeChannel)}
                      className="px-2 py-1.5 rounded-lg bg-red-600 text-xs font-medium text-white hover:bg-red-500"
                    >
                      삭제 확인
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteChannelId(null)}
                      className="px-2 py-1.5 rounded-lg bg-[#F4F6FA] border border-[#CBD5E1] text-xs text-[#475569] hover:text-[#0F172A]"
                    >
                      취소
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteChannelId(activeChannel.id)}
                    className="p-1.5 rounded-lg bg-[#F4F6FA] border border-[#CBD5E1] text-[#475569] hover:text-red-700"
                    title="채널 삭제"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            )}
            <div className="flex items-center gap-2 bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg px-2.5 py-1.5">
              <Search className="w-3.5 h-3.5 text-[#475569]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="메시지 검색"
                className="bg-transparent text-xs text-[#0F172A] focus:outline-none w-28 sm:w-40"
              />
            </div>
          </div>
        </div>

        {/* Channel Members Management Drawer */}
        {showMembers && activeChannel && canManageChannel && (
          <div className="px-5 py-3 bg-[#FFFFFF] border-b border-[#E2E8F0] space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[#0F172A]">채널 멤버 관리 ({activeChannel.memberIds.length}명)</p>
              <button onClick={() => setShowMembers(false)} className="text-[#475569] hover:text-[#0F172A]">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex gap-2">
              <input
                value={inviteUid}
                onChange={(e) => setInviteUid(e.target.value)}
                placeholder="초대할 사용자 ID 붙여넣기"
                className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
              />
              <button
                type="button"
                onClick={() => handleInviteMember(inviteUid)}
                className="px-3 py-1.5 text-xs font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] shrink-0"
              >
                초대
              </button>
            </div>
            {friends.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {friends
                  .filter((f) => !activeChannel.memberIds.includes(f.friendUid))
                  .map((f) => (
                    <button
                      key={f.friendUid}
                      type="button"
                      onClick={() => handleInviteMember(f.friendUid)}
                      className="text-[11px] px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-[#334155] hover:text-[#0F172A]"
                    >
                      + {f.friendName} 초대
                    </button>
                  ))}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {activeChannel.memberIds.map((uid) => (
                <span
                  key={uid}
                  className="inline-flex items-center gap-1.5 text-[11px] px-2 py-1 rounded bg-[#F8FAFC] text-[#334155]"
                >
                  {uid === activeChannel.createdBy ? `${uid.slice(0, 10)} (방장)` : uid.slice(0, 10)}
                  {uid !== activeChannel.createdBy && (
                    <button
                      type="button"
                      onClick={() => handleRemoveMember(uid)}
                      className="text-[#64748B] hover:text-red-700"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-4 max-h-[500px]">
          {messagesLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#475569]">
              <Loader2 className="w-4 h-4 animate-spin text-[#4F46E5]" />
              실시간 메시지 동기화 중...
            </div>
          ) : !activeChannel ? (
            <p className="text-sm text-[#475569] text-center py-12">
              왼쪽에서 채널을 선택하거나 기본 채널을 만들어 주세요.
            </p>
          ) : filteredMessages.length === 0 ? (
            <p className="text-sm text-[#475569] text-center py-12">
              {search ? '검색 결과가 없습니다.' : '아직 메시지가 없습니다. 첫 대화를 시작해 보세요.'}
            </p>
          ) : (
            filteredMessages.map((m) => (
              <div key={m.id} className="group space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-medium text-[#0F172A]">{m.senderName}</span>
                  <span className="text-xs text-[#64748B] tabular-nums">
                    {formatFsDate(m.createdAt)}
                    {m.edited ? ' · 수정됨' : ''}
                  </span>
                </div>
                {m.replyPreview && (
                  <p className="text-xs text-[#475569] pl-3 border-l border-[#CBD5E1]">
                    답장: {m.replyPreview}
                  </p>
                )}
                {editingId === m.id ? (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      className="flex-1 px-3 py-1.5 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                    />
                    <button
                      onClick={() => handleEditSave(m)}
                      className="px-3 py-1.5 text-xs bg-[#4F46E5] text-white rounded-lg"
                    >
                      저장
                    </button>
                    <button
                      onClick={() => setEditingId(null)}
                      className="px-2 py-1.5 text-xs text-[#475569]"
                    >
                      취소
                    </button>
                  </div>
                ) : (
                  <p
                    className={`text-sm leading-relaxed break-words ${
                      m.deleted ? 'text-[#64748B] italic' : 'text-[#0F172A]'
                    }`}
                  >
                    {m.content}
                  </p>
                )}

                {!m.deleted && m.attachmentId && m.attachmentName && m.attachmentType && (
                  <ChatAttachmentView
                    fileId={m.attachmentId}
                    name={m.attachmentName}
                    kind={m.attachmentType}
                    mimeType={m.attachmentMime || 'application/octet-stream'}
                    sizeBytes={m.attachmentSize}
                    durationSec={m.attachmentDurationSec}
                  />
                )}

                {!m.deleted && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {Object.entries(m.reactions || {})
                      .filter(([, users]) => Array.isArray(users) && users.length > 0)
                      .map(([emoji, users]) => (
                        <button
                          key={emoji}
                          onClick={() => handleReact(m, emoji)}
                          className={`text-xs px-2 py-0.5 rounded tabular-nums ${
                            users.includes(userId)
                              ? 'bg-[#4F46E5]/25 text-[#4338CA] border border-[#4F46E5]/50'
                              : 'bg-[#E2E8F0] text-[#334155] hover:bg-[#CBD5E1]'
                          }`}
                        >
                          {emoji} {users.length}
                        </button>
                      ))}
                    <div className="opacity-70 group-hover:opacity-100 flex items-center gap-1 transition-opacity">
                      {REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          onClick={() => handleReact(m, emoji)}
                          className="text-xs px-1.5 py-0.5 rounded hover:bg-[#EEF2F7]"
                        >
                          {emoji}
                        </button>
                      ))}
                      <button
                        onClick={() => setReplyTo(m)}
                        className="p-1 text-[#475569] hover:text-[#0F172A]"
                        title="답장"
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </button>
                      {m.senderId === userId && (
                        <button
                          onClick={() => {
                            setEditingId(m.id);
                            setEditDraft(m.content);
                          }}
                          className="p-1 text-[#475569] hover:text-[#0F172A]"
                          title="수정"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {(m.senderId === userId || isAdmin) && (
                        <button
                          onClick={() => handleDeleteMessage(m)}
                          className="p-1 text-[#475569] hover:text-red-700"
                          title="삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>

        {/* Composer */}
        <form onSubmit={handleSend} className="p-4 border-t border-[#E2E8F0] space-y-2.5">
          {replyTo && (
            <div className="flex items-center justify-between text-xs text-[#334155] bg-[#FFFFFF] px-3 py-1.5 rounded-lg">
              <span className="truncate">답장 대상: {replyTo.senderName} — {replyTo.content}</span>
              <button type="button" onClick={() => setReplyTo(null)} className="text-[#4F46E5] ml-2 shrink-0">
                취소
              </button>
            </div>
          )}

          {isRecording && (
            <div className="flex items-center justify-between gap-3 bg-red-50 border border-red-200 px-3.5 py-2.5 rounded-xl">
              <div className="flex items-center gap-2 text-xs text-red-700 tabular-nums">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
                녹음 중 {formatDuration(recordSeconds)} / {formatDuration(MAX_VOICE_SECONDS)}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stopRecordingInternal(true)}
                  className="px-2.5 py-1 text-xs rounded-lg bg-[#FFFFFF] text-[#334155] hover:text-[#0F172A]"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={() => stopRecordingInternal(false)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-red-600 text-white hover:bg-red-500"
                >
                  <Square className="w-3 h-3 fill-current" />
                  녹음 완료
                </button>
              </div>
            </div>
          )}

          {pendingAttachment && !isRecording && (
            <div className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[#4F46E5] truncate">
                  전송 대기 ({pendingAttachment.kind}) · {pendingAttachment.name} ·{' '}
                  {formatFileSize(pendingAttachment.sizeBytes)}
                  {pendingAttachment.durationSec ? ` · ${formatDuration(pendingAttachment.durationSec)}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPendingAttachment(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="text-[#475569] hover:text-[#0F172A] shrink-0"
                >
                  제거
                </button>
              </div>
              {pendingAttachment.kind === 'image' && (
                <img
                  src={pendingAttachment.previewUrl}
                  alt={pendingAttachment.name}
                  className="max-h-36 rounded-lg object-contain border border-[#E2E8F0]"
                />
              )}
              {pendingAttachment.kind === 'voice' && (
                <audio controls src={pendingAttachment.previewUrl} className="w-full h-9" />
              )}
              {pendingAttachment.kind === 'video' && (
                <video controls src={pendingAttachment.previewUrl} className="max-h-40 rounded-lg bg-black" />
              )}
            </div>
          )}

          {uploadStatus && (
            <div className="flex items-center gap-2 text-xs text-[#4F46E5] px-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{uploadStatus}</span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <label
              className="p-2.5 rounded-lg bg-[#F4F6FA] border border-[#CBD5E1] text-[#475569] hover:text-[#0F172A] cursor-pointer shrink-0"
              title="사진/동영상/오디오/파일 업로드 (최대 3.5MB)"
            >
              <Paperclip className="w-4 h-4" />
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => handleFileSelected(e.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              onClick={isRecording ? () => stopRecordingInternal(false) : handleStartRecording}
              className={`p-2.5 rounded-lg border shrink-0 transition-colors ${
                isRecording
                  ? 'bg-red-50 border-red-400 text-red-700'
                  : 'bg-[#F4F6FA] border-[#CBD5E1] text-[#475569] hover:text-[#0F172A]'
              }`}
              title={isRecording ? '녹음 완료' : '음성 메시지 녹음'}
            >
              {isRecording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={sending}
              placeholder={
                isSignedIn
                  ? '메시지를 입력하세요...'
                  : '로그인 후 채팅에 참여할 수 있습니다.'
              }
              className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#4F46E5]"
            />
            <button
              type="submit"
              disabled={sending || isRecording}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] shrink-0 disabled:opacity-60"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              전송
            </button>
          </div>
        </form>
      </section>

      {/* Right: Online Presence & Persisted Friends */}
      <aside className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-5">
        {isSignedIn && (
          <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-2.5 space-y-1">
            <p className="text-[11px] text-[#475569]">내 채팅 ID (친구 추가용)</p>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-[#0F172A] truncate">{userId}</span>
              <button
                type="button"
                onClick={handleCopyMyId}
                className="p-1 rounded text-[#4F46E5] hover:text-[#4338CA] shrink-0"
                title="ID 복사"
              >
                {copiedId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        )}

        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] mb-3">
            <Users className="w-4 h-4 text-[#4F46E5]" />
            접속 중 ({presence.length})
          </div>
          {presence.length === 0 ? (
            <p className="text-xs text-[#64748B]">현재 접속 표시된 멤버가 없습니다.</p>
          ) : (
            <ul className="space-y-2">
              {presence.slice(0, 15).map((p) => (
                <li key={p.uid} className="flex items-center justify-between gap-2 text-xs text-[#334155]">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                    <span className="truncate">{p.name}</span>
                  </span>
                  {isSignedIn && p.uid !== userId && !friends.some((f) => f.friendUid === p.uid) && (
                    <button
                      type="button"
                      onClick={() => handleAddFriend(p.uid, p.name)}
                      className="text-[10px] text-[#4F46E5] hover:text-[#4338CA] shrink-0"
                    >
                      +친구
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-[#E2E8F0] pt-4 space-y-2.5">
          <p className="text-sm font-semibold text-[#0F172A]">친구 목록 ({friends.length})</p>
          <div className="space-y-1.5">
            <input
              value={friendUidInput}
              onChange={(e) => setFriendUidInput(e.target.value)}
              placeholder="친구 ID 붙여넣기"
              className="w-full px-2.5 py-1.5 text-xs bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
            <div className="flex gap-1.5">
              <input
                value={friendNameInput}
                onChange={(e) => setFriendNameInput(e.target.value)}
                placeholder="표시 이름"
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
              />
              <button
                type="button"
                onClick={() => handleAddFriend(friendUidInput, friendNameInput)}
                className="p-1.5 rounded-lg bg-[#EEF2F7] text-[#0F172A] hover:bg-[#CBD5E1] shrink-0"
                title="친구 추가"
              >
                <UserPlus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {!isSignedIn ? (
            <p className="text-xs text-[#64748B]">로그인 후 친구 목록이 저장됩니다.</p>
          ) : friends.length === 0 ? (
            <p className="text-xs text-[#64748B]">저장된 친구가 없습니다.</p>
          ) : (
            <ul className="space-y-2">
              {friends.map((f) => (
                <li key={f.friendUid} className="flex items-center justify-between gap-2 text-xs text-[#334155]">
                  <span className="truncate">{f.friendName}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartDm(f)}
                      className="p-1 text-[#4F46E5] hover:text-[#4338CA]"
                      title="1:1 대화 시작"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveFriend(f.friendUid)}
                      className="text-[#64748B] hover:text-red-700"
                    >
                      삭제
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
};
