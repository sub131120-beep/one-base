import React, { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Flag, Heart, MessageSquare, Plus, Search, Trash2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';

type BoardKey = 'free' | 'qna' | 'game' | 'resource' | 'creator' | 'notice';

const BOARDS: { key: BoardKey; label: string }[] = [
  { key: 'free', label: '자유 게시판' },
  { key: 'qna', label: '질문 및 답변' },
  { key: 'game', label: '게임 게시판' },
  { key: 'resource', label: '자료 게시판' },
  { key: 'creator', label: '제작자 게시판' },
  { key: 'notice', label: '공지사항' },
];

interface PostRow {
  id: string;
  authorId: string;
  authorName: string;
  board: BoardKey;
  title: string;
  content: string;
  likesCount: number;
  commentsCount: number;
  createdAt?: { seconds: number };
}

interface CommentRow {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  content: string;
}

interface CommunityModuleProps {
  userId: string;
  userName: string;
  isSignedIn: boolean;
  isAdmin?: boolean;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

export const CommunityModule: React.FC<CommunityModuleProps> = ({
  userId,
  userName,
  isSignedIn,
  isAdmin = false,
  onOpenAuth,
  onNotify,
}) => {
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [activeBoard, setActiveBoard] = useState<'all' | BoardKey>('all');
  const [sortBy, setSortBy] = useState<'latest' | 'popular'>('latest');
  const [search, setSearch] = useState('');
  const [showCompose, setShowCompose] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [board, setBoard] = useState<BoardKey>('free');
  const [selectedPost, setSelectedPost] = useState<PostRow | null>(null);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [commentDraft, setCommentDraft] = useState('');
  const [loading, setLoading] = useState(true);

  const loadPosts = async () => {
    setLoading(true);
    try {
      const q = query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(40));
      const snap = await getDocs(q);
      setPosts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PostRow, 'id'>) })));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'posts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPosts().catch(() => setLoading(false));
  }, []);

  const loadComments = async (postId: string) => {
    try {
      const q = query(collection(db, 'posts', postId, 'comments'), orderBy('createdAt', 'asc'), limit(50));
      const snap = await getDocs(q);
      setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentRow, 'id'>) })));
    } catch (err) {
      console.error(err);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    if (!title.trim() || !content.trim()) return;
    try {
      await addDoc(collection(db, 'posts'), {
        authorId: userId,
        authorName: userName.slice(0, 40),
        board,
        title: title.trim().slice(0, 120),
        content: content.trim().slice(0, 4000),
        likesCount: 0,
        commentsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTitle('');
      setContent('');
      setShowCompose(false);
      onNotify('게시글이 등록되었습니다.');
      await loadPosts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '게시글 등록에 실패했습니다. 이메일 인증을 확인해 주세요.');
    }
  };

  const handleLike = async (post: PostRow) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      await updateDoc(doc(db, 'posts', post.id), {
        likesCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, likesCount: p.likesCount + 1 } : p)));
    } catch {
      onNotify('좋아요 처리에 실패했습니다.');
    }
  };

  const handleDeletePost = async (post: PostRow) => {
    try {
      await deleteDoc(doc(db, 'posts', post.id));
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      if (selectedPost?.id === post.id) setSelectedPost(null);
      onNotify('게시글이 삭제되었습니다.');
    } catch {
      onNotify('삭제 권한이 없습니다.');
    }
  };

  const handleComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPost || !commentDraft.trim()) return;
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      await addDoc(collection(db, 'posts', selectedPost.id, 'comments'), {
        postId: selectedPost.id,
        authorId: userId,
        authorName: userName.slice(0, 40),
        content: commentDraft.trim().slice(0, 1000),
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'posts', selectedPost.id), {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      setCommentDraft('');
      await loadComments(selectedPost.id);
      await loadPosts();
    } catch {
      onNotify('댓글 등록에 실패했습니다.');
    }
  };

  const handleReport = async (postId: string) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    try {
      await addDoc(collection(db, 'reports'), {
        reporterId: userId,
        targetType: 'post',
        targetId: postId,
        reason: '부적절한 게시글 신고',
        status: 'open',
        createdAt: serverTimestamp(),
      });
      onNotify('신고가 접수되었습니다.');
    } catch {
      onNotify('신고 접수에 실패했습니다.');
    }
  };

  const filtered = posts
    .filter((p) => (activeBoard === 'all' ? true : p.board === activeBoard))
    .filter((p) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return p.title.toLowerCase().includes(q) || p.content.toLowerCase().includes(q);
    })
    .sort((a, b) => (sortBy === 'popular' ? b.likesCount - a.likesCount : 0));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#0F172A]">One.base Community</h1>
          <p className="text-sm text-[#475569] mt-1">자유롭게 질문하고 자료와 창작 경험을 공유하세요.</p>
        </div>
        <button
          onClick={() => (isSignedIn ? setShowCompose((v) => !v) : onOpenAuth())}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] transition-colors"
        >
          <Plus className="w-4 h-4" />
          글 작성
        </button>
      </div>

      {/* Board filter tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-[#FFFFFF] p-1 rounded-lg border border-[#E2E8F0]">
          <button
            onClick={() => setActiveBoard('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeBoard === 'all' ? 'bg-[#E2E8F0] text-[#0F172A]' : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            전체
          </button>
          {BOARDS.map((b) => (
            <button
              key={b.key}
              onClick={() => setActiveBoard(b.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeBoard === b.key ? 'bg-[#E2E8F0] text-[#0F172A]' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 px-3 py-1.5 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg">
            <Search className="w-3.5 h-3.5 text-[#475569]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="게시글 검색"
              className="bg-transparent text-xs text-[#0F172A] focus:outline-none w-36"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'latest' | 'popular')}
            className="px-3 py-1.5 text-xs bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg text-[#0F172A]"
          >
            <option value="latest">최신순</option>
            <option value="popular">인기순</option>
          </select>
        </div>
      </div>

      {showCompose && (
        <form onSubmit={handlePublish} className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3">
            <select
              value={board}
              onChange={(e) => setBoard(e.target.value as BoardKey)}
              className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            >
              {BOARDS.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label}
                </option>
              ))}
            </select>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="제목을 입력하세요"
              required
              className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          </div>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="내용을 입력하세요"
            rows={4}
            required
            className="w-full px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCompose(false)} className="px-4 py-2 text-sm text-[#475569]">
              취소
            </button>
            <button type="submit" className="px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg">
              등록
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4">
        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl divide-y divide-[#E9EEF6]">
          {loading ? (
            <p className="p-6 text-sm text-[#475569]">게시글을 불러오는 중입니다...</p>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm text-[#334155]">등록된 게시글이 없습니다.</p>
              <p className="text-xs text-[#64748B]">첫 번째 글을 작성해 커뮤니티를 시작해 보세요.</p>
            </div>
          ) : (
            filtered.map((p) => (
              <div
                key={p.id}
                onClick={() => {
                  setSelectedPost(p);
                  loadComments(p.id).catch(() => {});
                }}
                className={`p-5 cursor-pointer transition-colors ${
                  selectedPost?.id === p.id ? 'bg-[#EEF2F7]' : 'hover:bg-[#F1F5F9]'
                }`}
              >
                <p className="text-xs text-[#475569]">
                  {BOARDS.find((b) => b.key === p.board)?.label} · {p.authorName}
                </p>
                <h3 className="text-base font-medium text-[#0F172A] mt-1">{p.title}</h3>
                <p className="text-sm text-[#475569] mt-1 line-clamp-2">{p.content}</p>
                <div className="flex items-center gap-4 mt-3 text-xs text-[#475569] tabular-nums">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleLike(p);
                    }}
                    className="inline-flex items-center gap-1 hover:text-[#4F46E5]"
                  >
                    <Heart className="w-3.5 h-3.5" />
                    {p.likesCount}
                  </button>
                  <span className="inline-flex items-center gap-1">
                    <MessageSquare className="w-3.5 h-3.5" />
                    {p.commentsCount}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleReport(p.id);
                    }}
                    className="inline-flex items-center gap-1 hover:text-amber-700"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    신고
                  </button>
                  {(p.authorId === userId || isAdmin) && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeletePost(p);
                      }}
                      className="inline-flex items-center gap-1 hover:text-red-700 ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {isAdmin && p.authorId !== userId ? '관리자 삭제' : '삭제'}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <aside className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5 space-y-4 h-fit">
          {selectedPost ? (
            <>
              <div>
                <p className="text-xs text-[#4F46E5]">
                  {BOARDS.find((b) => b.key === selectedPost.board)?.label} · {selectedPost.authorName}
                </p>
                <h3 className="text-lg font-semibold text-[#0F172A] mt-1">{selectedPost.title}</h3>
                <p className="text-sm text-[#334155] mt-3 whitespace-pre-wrap leading-relaxed">
                  {selectedPost.content}
                </p>
              </div>
              <div className="border-t border-[#E2E8F0] pt-4 space-y-3">
                <p className="text-xs font-medium text-[#334155]">댓글 ({comments.length})</p>
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {comments.map((c) => (
                    <div key={c.id} className="bg-[#FFFFFF] rounded-lg p-3 flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-[#0F172A]">{c.authorName}</p>
                        <p className="text-xs text-[#334155] mt-1">{c.content}</p>
                      </div>
                      {(c.authorId === userId || isAdmin) && selectedPost && (
                        <button
                          onClick={async () => {
                            try {
                              await deleteDoc(doc(db, 'posts', selectedPost.id, 'comments', c.id));
                              await loadComments(selectedPost.id);
                              onNotify('댓글이 삭제되었습니다.');
                            } catch {
                              onNotify('댓글 삭제 권한을 확인해 주세요.');
                            }
                          }}
                          className="text-[11px] text-[#64748B] hover:text-red-700 shrink-0"
                        >
                          삭제
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <form onSubmit={handleComment} className="flex gap-2">
                  <input
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    placeholder="댓글을 입력하세요"
                    className="flex-1 min-w-0 px-3 py-2 text-xs bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 text-xs font-medium bg-[#4F46E5] text-white rounded-lg shrink-0"
                  >
                    등록
                  </button>
                </form>
              </div>
            </>
          ) : (
            <p className="text-sm text-[#475569]">왼쪽 목록에서 게시글을 선택해 상세 내용과 댓글을 확인하세요.</p>
          )}
        </aside>
      </div>
    </div>
  );
};
