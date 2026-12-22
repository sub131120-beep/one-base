import React, { useEffect, useState } from 'react';
import { Award, Check, ShoppingBag, UserCheck } from 'lucide-react';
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
  wallet: WalletAccount | null;
  transactions: PointTx[];
  onRefreshWallet: () => Promise<void>;
  onCheckIn: () => Promise<void>;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

export const ShopPointsModule: React.FC<ShopPointsModuleProps> = ({
  userId,
  userName,
  isSignedIn,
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

  const loadShop = async () => {
    const res = await apiFetch<{ items: ShopItem[] }>('/api/shop');
    setItems(Array.isArray(res?.items) ? res.items : []);
  };

  useEffect(() => {
    loadShop().catch(() => {});
  }, []);

  const handlePurchase = async (item: ShopItem) => {
    if (!isSignedIn) {
      onOpenAuth();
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
          <h1 className="text-2xl font-semibold text-[#F1F5F9]">One.base Point Shop</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            현금 가치가 없는 플랫폼 내 가상 포인트로 디지털 테마, 배지, 칭호, 위젯을 안전하게 거래합니다.
          </p>
        </div>
        <button
          onClick={() => (isSignedIn ? onCheckIn() : onOpenAuth())}
          disabled={checkedIn}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#F1F5F9] text-[#080C14] rounded-lg hover:bg-white disabled:opacity-40"
        >
          <UserCheck className="w-4 h-4" />
          {checkedIn ? '오늘 출석 완료' : '출석 체크 +50P'}
        </button>
      </div>

      {/* Wallet KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#0F1623] border border-[#1F2D45] rounded-xl p-5">
        <div>
          <p className="text-xs text-[#94A3B8]">보유 포인트</p>
          <p className="text-2xl font-semibold tabular-nums text-[#818CF8] mt-1">
            {(wallet?.points ?? 0).toLocaleString()} P
          </p>
        </div>
        <div>
          <p className="text-xs text-[#94A3B8]">레벨 및 경험치</p>
          <p className="text-2xl font-semibold tabular-nums text-white mt-1">
            Lv. {wallet?.level ?? 1} · {wallet?.xp ?? 0} XP
          </p>
        </div>
        <div>
          <p className="text-xs text-[#94A3B8]">보유 디지털 아이템</p>
          <p className="text-2xl font-semibold tabular-nums text-white mt-1">
            {wallet?.inventory.length ?? 0}개
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 bg-[#0F1623] p-1 rounded-lg border border-[#1F2D45] w-fit">
        {['전체', '테마', '배지', '칭호', '위젯'].map((c) => (
          <button
            key={c}
            onClick={() => setCategory(c)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${
              category === c ? 'bg-[#1E2B42] text-white' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {filtered.map((item) => {
          const owned = wallet?.inventory.includes(item.id);
          return (
            <article key={item.id} className="bg-[#0F1623] border border-[#1F2D45] rounded-xl overflow-hidden flex flex-col">
              <div className={`h-28 bg-gradient-to-br ${item.previewStyle} flex items-center justify-center border-b border-[#1F2D45]`}>
                <Award className="w-8 h-8 text-[#818CF8] opacity-85" />
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <p className="text-xs text-[#94A3B8] tabular-nums">
                    {item.category} · 재고 {item.stock}
                  </p>
                  <h3 className="text-sm font-semibold text-white mt-1">{item.name}</h3>
                  <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">{item.description}</p>
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-[#818CF8] tabular-nums">
                    {item.price.toLocaleString()} P
                  </p>
                  <button
                    onClick={() => handlePurchase(item)}
                    disabled={owned || item.stock <= 0 || buyingId === item.id}
                    className={`w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg transition-colors ${
                      owned
                        ? 'bg-[#172033] text-[#94A3B8]'
                        : 'bg-[#F1F5F9] text-[#080C14] hover:bg-white disabled:opacity-40'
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

      {/* Transaction History */}
      <section className="bg-[#0F1623] border border-[#1F2D45] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1F2D45]">
          <h2 className="text-sm font-semibold text-white">포인트 거래 내역</h2>
        </div>
        {transactions.length === 0 ? (
          <p className="p-6 text-sm text-[#94A3B8]">아직 기록된 포인트 내역이 없습니다.</p>
        ) : (
          <div className="divide-y divide-[#1A263B]">
            {transactions.slice(0, 12).map((tx) => (
              <div key={tx.id} className="px-5 py-3 flex items-center justify-between gap-4 text-sm">
                <div>
                  <p className="text-[#E5E7EB]">{tx.reason}</p>
                  <p className="text-xs text-[#6B7280] tabular-nums">{formatKoreanDate(tx.createdAt)}</p>
                </div>
                <span
                  className={`font-medium tabular-nums whitespace-nowrap ${
                    tx.amount >= 0 ? 'text-[#818CF8]' : 'text-[#9CA3AF]'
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
