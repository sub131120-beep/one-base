import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  type Timestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import type { PointTx, WalletAccount } from './types';

function toIso(ts?: Timestamp | string | null): string {
  if (!ts) return new Date().toISOString();
  if (typeof ts === 'string') return ts;
  if (typeof ts.toDate === 'function') return ts.toDate().toISOString();
  return new Date().toISOString();
}

export function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function makeDefaultWallet(uid: string, displayName: string): WalletAccount {
  return {
    uid,
    displayName: (displayName || '멤버').slice(0, 40),
    points: 0,
    xp: 0,
    level: 1,
    lastCheckIn: '',
    inventory: [],
    badges: [],
    friends: [],
    status: 'active',
    activity: [],
  };
}

export async function fetchWalletFromFirestore(
  uid: string,
  displayName: string,
): Promise<{ wallet: WalletAccount; transactions: PointTx[] }> {
  const walletRef = doc(db, 'userWallets', uid);
  const [wSnap, txSnap] = await Promise.all([
    getDoc(walletRef).catch(() => null),
    getDocs(
      query(
        collection(db, 'userWallets', uid, 'transactions'),
        orderBy('createdAt', 'desc'),
        limit(20),
      ),
    ).catch(() => null),
  ]);

  const transactions: PointTx[] = txSnap
    ? txSnap.docs.map((d) => {
        const v = d.data() as {
          uid?: string;
          amount?: number;
          type?: PointTx['type'];
          reason?: string;
          createdAt?: Timestamp | string | null;
        };
        return {
          id: d.id,
          uid: v.uid || uid,
          amount: typeof v.amount === 'number' ? v.amount : 0,
          type: v.type || 'earn',
          reason: v.reason || '포인트 변동',
          createdAt: toIso(v.createdAt),
        };
      })
    : [];

  if (!wSnap || !wSnap.exists()) {
    return {
      wallet: {
        ...makeDefaultWallet(uid, displayName),
        activity: transactions.slice(0, 10).map((t) => ({
          id: t.id,
          text: `${t.reason} (${t.amount >= 0 ? `+${t.amount}` : t.amount}P)`,
          createdAt: t.createdAt,
        })),
      },
      transactions,
    };
  }

  const d = wSnap.data() as Partial<WalletAccount>;
  const wallet: WalletAccount = {
    uid,
    displayName: (d.displayName || displayName || '멤버').slice(0, 40),
    points: typeof d.points === 'number' ? d.points : 0,
    xp: typeof d.xp === 'number' ? d.xp : 0,
    level: typeof d.level === 'number' ? d.level : 1,
    lastCheckIn: typeof d.lastCheckIn === 'string' ? d.lastCheckIn : '',
    inventory: Array.isArray(d.inventory) ? d.inventory : [],
    badges: Array.isArray(d.badges) ? d.badges : [],
    activeTitle: typeof d.activeTitle === 'string' ? d.activeTitle : undefined,
    friends: [],
    status: 'active',
    activity: transactions.slice(0, 10).map((t) => ({
      id: t.id,
      text: `${t.reason} (${t.amount >= 0 ? `+${t.amount}` : t.amount}P)`,
      createdAt: t.createdAt,
    })),
  };

  return { wallet, transactions };
}

export async function performDailyCheckInInFirestore(
  uid: string,
  displayName: string,
): Promise<{ alreadyCheckedIn: boolean; wallet: WalletAccount; tx?: PointTx }> {
  const today = getTodayKey();
  const safeName = (displayName || '멤버').slice(0, 40);
  const walletRef = doc(db, 'userWallets', uid);
  const txId = `checkin-${today}`;
  const txRef = doc(db, 'userWallets', uid, 'transactions', txId);

  let alreadyCheckedIn = false;
  let nextWallet = makeDefaultWallet(uid, safeName);

  await runTransaction(db, async (trx) => {
    const snap = await trx.get(walletRef);
    if (!snap.exists()) {
      nextWallet = {
        ...makeDefaultWallet(uid, safeName),
        points: 50,
        xp: 25,
        level: 1,
        lastCheckIn: today,
      };
      trx.set(walletRef, {
        uid,
        displayName: safeName,
        points: 50,
        xp: 25,
        level: 1,
        lastCheckIn: today,
        inventory: [],
        badges: [],
        updatedAt: serverTimestamp(),
      });
      trx.set(txRef, {
        uid,
        amount: 50,
        type: 'earn',
        reason: `일일 출석 체크 (${today})`,
        createdAt: serverTimestamp(),
      });
      return;
    }

    const cur = snap.data() as Partial<WalletAccount>;
    if (cur.lastCheckIn === today) {
      alreadyCheckedIn = true;
      nextWallet = {
        ...makeDefaultWallet(uid, safeName),
        points: typeof cur.points === 'number' ? cur.points : 0,
        xp: typeof cur.xp === 'number' ? cur.xp : 0,
        level: typeof cur.level === 'number' ? cur.level : 1,
        lastCheckIn: today,
        inventory: Array.isArray(cur.inventory) ? cur.inventory : [],
        badges: Array.isArray(cur.badges) ? cur.badges : [],
        activeTitle: typeof cur.activeTitle === 'string' ? cur.activeTitle : undefined,
      };
      return;
    }

    const curPoints = typeof cur.points === 'number' ? cur.points : 0;
    const curXp = typeof cur.xp === 'number' ? cur.xp : 0;
    const curLevel = typeof cur.level === 'number' ? cur.level : 1;
    const newPoints = curPoints + 50;
    const newXp = curXp + 25;
    const leveledUp = Math.floor(newXp / 100) > Math.floor(curXp / 100);
    const newLevel = Math.min(999, curLevel + (leveledUp ? 1 : 0));

    nextWallet = {
      ...makeDefaultWallet(uid, safeName),
      points: newPoints,
      xp: newXp,
      level: newLevel,
      lastCheckIn: today,
      inventory: Array.isArray(cur.inventory) ? cur.inventory : [],
      badges: Array.isArray(cur.badges) ? cur.badges : [],
      activeTitle: typeof cur.activeTitle === 'string' ? cur.activeTitle : undefined,
    };

    trx.update(walletRef, {
      displayName: safeName,
      points: newPoints,
      xp: newXp,
      level: newLevel,
      lastCheckIn: today,
      updatedAt: serverTimestamp(),
    });
    trx.set(txRef, {
      uid,
      amount: 50,
      type: 'earn',
      reason: `일일 출석 체크 (${today})`,
      createdAt: serverTimestamp(),
    });
  });

  if (alreadyCheckedIn) {
    return { alreadyCheckedIn: true, wallet: nextWallet };
  }

  return {
    alreadyCheckedIn: false,
    wallet: nextWallet,
    tx: {
      id: txId,
      uid,
      amount: 50,
      type: 'earn',
      reason: `일일 출석 체크 (${today})`,
      createdAt: new Date().toISOString(),
    },
  };
}
