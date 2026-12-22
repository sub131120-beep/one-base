import React, { useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { Award, Check, Plus, ShoppingBag, Trash2, UserCheck } from 'lucide-react';
import { db } from '../lib/firebase';
import {
  apiFetch,
  formatKoreanDate,
  type PointTx,
  type ShopItem,
  type WalletAccount,
} from '../lib/types';

interface ShopPointsModuleProps {
  userId: string;
  userName: string;
  isSignedIn: boolean;
  isAdmin?: boolean;
  wallet: WalletAccount | null;
  transactions: PointTx[];
  onRefreshWallet: () => Promise<void>;
  onCheckIn: () => Promise<void>;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

const SHOP_CATEGORIES: ShopItem['category'][] = [
  '테마',
  '배지',
  '칭호',
  '프로필 장식',
  '위젯',
  '게임 보상',
  '제작자 상품',
];

const PREVIEW_PRESETS = [
  { label: '인디고 글로우', value: 'from-indigo-50 to-slate-100' },
  { label: '스카이 브리즈', value: 'from-sky-50 to-blue-100' },
  { label: '민트 클린', value: 'from-emerald-50 to-teal-100' },
  { label: '앰버 골드', value: 'from-amber-50 to-orange-100' },
  { label: '로즈 소프트', value: 'from-rose-50 to-pink-100' },
];

export const ShopPointsModule: React.FC<ShopPointsModuleProps> = ({
  userId,
  userName,
  isSignedIn,
  isAdmin = false,
  wallet,
  transactions,
  onRefreshWallet,
  onCheckIn,
  onOpenAuth,
  onNotify,
}) => {
  const [items, setItems] = useState<ShopItem[]>([]);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [category, setCategory] = useState<string>('전체');
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<ShopItem['category']>('테마');
  const [newPrice, setNewPrice] = useState(300);
  const [newStock, setNewStock] = useState(50);
  const [newDesc, setNewDesc] = useState('');
  const [newPreview, setNewPreview] = useState(PREVIEW_PRESETS[0].value);
  const [saving, setSaving] = useState(false);

  const loadShop = async () => {
    const [apiRes, fbSnap] = await Promise.all([
      apiFetch<{ items: ShopItem[] }>('/api/shop').catch(() => ({ items: [] as ShopItem[] })),
      getDocs(
        isAdmin
          ? query(collection(db, 'shopItems'), orderBy('createdAt', 'desc'))
          : query(collection(db, 'shopItems'), where('active', '==', true)),
      ).catch(() => null),
    ]);

    const serverItems = Array.isArray(apiRes?.items) ? apiRes.items : [];
    const fbItems: ShopItem[] = fbSnap
      ? fbSnap.docs.map((d) => {
          const v = d.data() as Partial<ShopItem>;
          return {
            id: d.id,
            name: v.name || '상점 아이템',
            description: v.description || '',
            category: (v.category as ShopItem['category']) || '테마',
            price: typeof v.price === 'number' ? v.price : 0,
            stock: typeof v.stock === 'number' ? v.stock : 0,
            limitPerUser: typeof v.limitPerUser === 'number' ? v.limitPerUser : 1,
            previewStyle: v.previewStyle || PREVIEW_PRESETS[0].value,
            deliveryType: v.deliveryType || '즉시 지급',
            active: v.active !== false,
            isFirestoreItem: true,
          };
        })
      : [];

    setItems([...fbItems, ...serverItems]);
  };

  useEffect(() => {
    loadShop().catch(() => {});
  }, [isAdmin]);

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (!newName.trim()) return;
    setSaving(true);
    try {
      await addDoc(collection(db, 'shopItems'), {
        name: newName.trim().slice(0, 60),
        description: newDesc.trim().slice(0, 300),
        category: newCategory,
        price: Math.max(0, Math.min(1_000_000, Math.floor(Number(newPrice) || 0))),
        stock: Math.max(0, Math.min(100_000, Math.floor(Number(newStock) || 0))),
        limitPerUser: 1,
        previewStyle: newPreview,
        deliveryType: '즉시 지급',
        active: true,
        createdBy: userId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewName('');
      setNewDesc('');
      setNewPrice(300);
      setNewStock(50);
      setShowAdd(false);
      onNotify('포인트 상점에 새 아이템이 추가되었습니다.');
      await loadShop();
    } catch {
      onNotify('아이템 추가 권한을 확인해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteItem = async (item: ShopItem) => {
    if (!isAdmin) return;
    if (!item.isFirestoreItem) {
      onNotify('기본 서버 아이템은 백엔드 관리에서 삭제할 수 있습니다.');
      return;
    }
    try {
      await deleteDoc(doc(db, 'shopItems', item.id));
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      onNotify(`"${item.name}" 아이템이 삭제되었습니다.`);
    } catch {
      onNotify('아이템 삭제 권한을 확인해 주세요.');
    }
  };

  const handlePurchase = async (item: ShopItem) => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    if (item.isFirestoreItem) {
      onNotify('안전한 포인트 차감 처리를 위해 상점 결제는 백엔드 서버 연결 시 활성화됩니다.');
      return;
    }
    if (buyingId) return;
    setBuyingId(item.id);
    try {
      const idempotencyKey = `buy-${userId}-${item.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      await apiFetch('/api/shop/purchase', {
        method: 'POST',
        body: JSON.stringify({
          uid: userId,
          name: userName,
          itemId: item.id,
          idempotencyKey,
        }),
      });
      await Promise.all([loadShop(), onRefreshWallet()]);
      onNotify(`"${item.name}" 구매가 완료되었습니다.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '구매 처리에 실패했습니다.');
    } finally {
      setBuyingId(null);
    }
  };

  const today = new Date().toISOString().slice(0, 10);
  const checkedIn = wallet?.lastCheckIn === today;
  const filtered = items.filter((i) => category === '전체' || i.category === category);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#0F172A]">One.base Point Shop</h1>
          <p className="text-sm text-[#475569] mt-1">
            플랫폼 내 가상 포인트로 디지털 테마, 배지, 칭호, 위젯을 확인하고 관리자가 직접 상품을 추가·삭제합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <button
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] rounded-lg hover:bg-[#F1F5F9]"
            >
              <Plus className="w-4 h-4 text-[#4F46E5]" />
              아이템 추가
            </button>
          )}
          <button
            onClick={() => (isSignedIn ? onCheckIn() : onOpenAuth())}
            disabled={checkedIn}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] disabled:opacity-40"
          >
            <UserCheck className="w-4 h-4" />
            {checkedIn ? '오늘 출석 완료' : '출석 체크 +50P'}
          </button>
        </div>
      </div>

      {isAdmin && showAdd && (
        <form onSubmit={handleAddItem} className="bg-[#FFFFFF] border border-[#CBD5E1] rounded-xl p-5 space-y-3">
          <p className="text-sm font-semibold text-[#0F172A]">관리자 상점 아이템 등록</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="아이템 이름"
              required
              maxLength={60}
              className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as ShopItem['category'])}
              className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            >
              {SHOP_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              max={1000000}
              value={newPrice}
              onChange={(e) => setNewPrice(Number(e.target.value))}
              placeholder="가격 (P)"
              required
              className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A] tabular-nums"
            />
            <input
              type="number"
              min={0}
              max={100000}
              value={newStock}
              onChange={(e) => setNewStock(Number(e.target.value))}
              placeholder="재고 수량"
              required
              className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A] tabular-nums"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_200px] gap-3">
            <input
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="아이템 설명"
              maxLength={300}
              className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
            <select
              value={newPreview}
              onChange={(e) => setNewPreview(e.target.value)}
              className="px-3 py-2 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            >
              {PREVIEW_PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  배경: {p.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 text-sm text-[#475569]">
              취소
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] disabled:opacity-50"
            >
              {saving ? '등록 중...' : '아이템 등록'}
            </button>
          </div>
        </form>
      )}

      {/* Wallet KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5">
        <div>
          <p className="text-xs text-[#475569]">보유 포인트</p>
          <p className="text-2xl font-semibold tabular-nums text-[#4F46E5] mt-1">
            {(wallet?.points ?? 0).toLocaleString()} P
          </p>
        </div>
        <div>
          <p className="text-xs text-[#475569]">레벨 및 경험치</p>
          <p className="text-2xl font-semibold tabular-nums text-[#0F172A] mt-1">
            Lv. {wallet?.level ?? 1} · {wallet?.xp ?? 0} XP
          </p>
        </div>
        <div>
          <p className="text-xs text-[#475569]">보유 디지털 아이템</p>
          <p className="text-2xl font-semibold tabular-nums text-[#0F172A] mt-1">
            {wallet?.inventory.length ?? 0}개
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 bg-[#FFFFFF] p-1 rounded-lg border border-[#E2E8F0] w-fit">
        {['전체', ...SHOP_CATEGORIES].map((c) => (
          <button
            key={c}
            onClick={() => setCategory(c)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${
              category === c ? 'bg-[#EEF2FF] text-[#4338CA]' : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-[#0F172A]">등록된 상점 아이템이 없습니다.</p>
          <p className="text-xs text-[#475569]">
            {isAdmin ? '상단의 "아이템 추가" 버튼으로 첫 상품을 등록해 보세요.' : '관리자가 상품을 등록하면 여기에 표시됩니다.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {filtered.map((item) => {
            const owned = wallet?.inventory.includes(item.id);
            return (
              <article key={item.id} className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl overflow-hidden flex flex-col">
                <div className={`h-28 bg-gradient-to-br ${item.previewStyle} flex items-center justify-center border-b border-[#E2E8F0] relative`}>
                  <Award className="w-8 h-8 text-[#4F46E5] opacity-85" />
                  {isAdmin && item.isFirestoreItem && (
                    <button
                      onClick={() => handleDeleteItem(item)}
                      className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-white/90 border border-[#CBD5E1] text-red-700 hover:bg-red-50"
                      title="아이템 삭제"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <p className="text-xs text-[#475569] tabular-nums">
                      {item.category} · 재고 {item.stock}
                    </p>
                    <h3 className="text-sm font-semibold text-[#0F172A] mt-1">{item.name}</h3>
                    <p className="text-xs text-[#475569] mt-1 leading-relaxed">{item.description || '디지털 아이템'}</p>
                  </div>
                  <div className="space-y-2">
                    <p className="text-sm font-semibold text-[#4F46E5] tabular-nums">
                      {item.price.toLocaleString()} P
                    </p>
                    <button
                      onClick={() => handlePurchase(item)}
                      disabled={owned || item.stock <= 0 || buyingId === item.id}
                      className={`w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg transition-colors ${
                        owned
                          ? 'bg-[#EEF2F7] text-[#475569]'
                          : 'bg-[#4F46E5] text-white hover:bg-[#4338CA] disabled:opacity-40'
                      }`}
                    >
                      {owned ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          보유 중
                        </>
                      ) : (
                        <>
                          <ShoppingBag className="w-3.5 h-3.5" />
                          {buyingId === item.id ? '결제 중...' : '구매하기'}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Transaction History */}
      <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0]">
          <h2 className="text-sm font-semibold text-[#0F172A]">포인트 거래 내역</h2>
        </div>
        {transactions.length === 0 ? (
          <p className="p-6 text-sm text-[#475569]">아직 기록된 포인트 내역이 없습니다.</p>
        ) : (
          <div className="divide-y divide-[#E9EEF6]">
            {transactions.slice(0, 12).map((tx) => (
              <div key={tx.id} className="px-5 py-3 flex items-center justify-between gap-4 text-sm">
                <div>
                  <p className="text-[#0F172A]">{tx.reason}</p>
                  <p className="text-xs text-[#64748B] tabular-nums">{formatKoreanDate(tx.createdAt)}</p>
                </div>
                <span
                  className={`font-medium tabular-nums whitespace-nowrap ${
                    tx.amount >= 0 ? 'text-[#4F46E5]' : 'text-[#475569]'
                  }`}
                >
                  {tx.amount >= 0 ? `+${tx.amount}` : tx.amount} P
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
