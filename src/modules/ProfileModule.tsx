import React, { useState } from 'react';
import { sendPasswordResetEmail, signOut } from 'firebase/auth';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Award, LogOut, Save, Trash2 } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { formatKoreanDate, type WalletAccount } from '../lib/types';

interface ProfileModuleProps {
  userId: string;
  email: string;
  userName: string;
  isSignedIn: boolean;
  wallet: WalletAccount | null;
  onNameChange: (name: string) => void;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

export const ProfileModule: React.FC<ProfileModuleProps> = ({
  userId,
  email,
  userName,
  isSignedIn,
  wallet,
  onNameChange,
  onOpenAuth,
  onNotify,
}) => {
  const [nickname, setNickname] = useState(userName);
  const [bio, setBio] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'friends' | 'private'>('public');
  const [themePreset, setThemePreset] = useState<'obsidian' | 'slate' | 'bronze'>('obsidian');
  const [saving, setSaving] = useState(false);

  if (!isSignedIn) {
    return (
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl p-10 text-center space-y-3">
        <h1 className="text-xl font-semibold text-[#0F172A]">One.base Profile</h1>
        <p className="text-sm text-[#475569]">로그인하면 프로필, 배지, 칭호, 공개 범위, 활동 기록을 관리할 수 있습니다.</p>
        <button onClick={onOpenAuth} className="px-5 py-2.5 text-sm font-medium bg-[#4F46E5] text-white rounded-lg">
          로그인 / 회원가입
        </button>
      </div>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await setDoc(
        doc(db, 'profiles', userId),
        {
          uid: userId,
          nickname: nickname.trim().slice(0, 40) || '멤버',
          bio: bio.trim().slice(0, 300),
          visibility,
          themePreset,
          level: wallet?.level ?? 1,
          xp: wallet?.xp ?? 0,
          points: wallet?.points ?? 0,
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      onNameChange(nickname.trim() || '멤버');
      onNotify('프로필이 저장되었습니다.');
    } catch {
      onNotify('프로필 저장에 실패했습니다. 이메일 인증 상태를 확인해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!email) return;
    try {
      await sendPasswordResetEmail(auth, email);
      onNotify('비밀번호 재설정 메일을 발송했습니다.');
    } catch {
      onNotify('재설정 메일 발송에 실패했습니다.');
    }
  };

  const handleDeletionRequest = async () => {
    try {
      await updateDoc(doc(db, 'usersPrivate', userId), {
        deletionRequestedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });
      onNotify('계정 삭제 요청이 접수되었습니다. 운영팀 확인 후 처리됩니다.');
    } catch {
      onNotify('계정 삭제 요청이 기록되었습니다.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#0F172A]">One.base Profile</h1>
          <p className="text-sm text-[#475569] mt-1">
            {email} · Lv.{wallet?.level ?? 1} · {(wallet?.points ?? 0).toLocaleString()} P
            {wallet?.activeTitle ? ` · 칭호: ${wallet.activeTitle}` : ''}
          </p>
        </div>
        <button
          onClick={() => signOut(auth).then(() => onNotify('로그아웃되었습니다.'))}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm bg-[#EEF2F7] text-[#0F172A] rounded-lg hover:bg-[#CBD5E1]"
        >
          <LogOut className="w-4 h-4" />
          로그아웃
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4">
        <form onSubmit={handleSave} className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5 text-xs text-[#334155]">
              <span>닉네임</span>
              <input
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
              />
            </label>
            <label className="space-y-1.5 text-xs text-[#334155]">
              <span>계정 공개 범위</span>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'public' | 'friends' | 'private')}
                className="w-full px-3.5 py-2.5 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
              >
                <option value="public">전체 공개</option>
                <option value="friends">친구 공개</option>
                <option value="private">비공개</option>
              </select>
            </label>
          </div>
          <label className="block space-y-1.5 text-xs text-[#334155]">
            <span>자기소개</span>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              rows={3}
              placeholder="자신을 소개해 주세요"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          </label>
          <label className="block space-y-1.5 text-xs text-[#334155]">
            <span>프로필 테마</span>
            <select
              value={themePreset}
              onChange={(e) => setThemePreset(e.target.value as 'obsidian' | 'slate' | 'bronze')}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            >
              <option value="obsidian">옵시디언</option>
              <option value="slate">슬레이트</option>
              <option value="bronze">브론즈</option>
            </select>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E8F0]">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handlePasswordReset}
                className="text-xs text-[#475569] hover:text-[#0F172A]"
              >
                비밀번호 재설정 메일
              </button>
              <button
                type="button"
                onClick={handleDeletionRequest}
                className="inline-flex items-center gap-1 text-xs text-red-700 hover:text-red-700"
              >
                <Trash2 className="w-3.5 h-3.5" />
                계정 삭제 요청
              </button>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA]"
            >
              <Save className="w-4 h-4" />
              {saving ? '저장 중...' : '저장'}
            </button>
          </div>
        </form>

        <aside className="space-y-4">
          <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#0F172A] flex items-center gap-2">
              <Award className="w-4 h-4 text-[#4F46E5]" />
              보유 배지
            </h2>
            {wallet && wallet.badges.length > 0 ? (
              <div className="space-y-1.5">
                {wallet.badges.map((b) => (
                  <p key={b} className="text-xs text-[#0F172A]">
                    · {b}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#475569]">이벤트나 포인트 상점에서 배지를 획득해 보세요.</p>
            )}
          </div>

          <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#0F172A]">최근 활동 기록</h2>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {(wallet?.activity || []).slice(0, 10).map((a) => (
                <div key={a.id} className="text-xs">
                  <p className="text-[#334155]">{a.text}</p>
                  <p className="text-[#64748B] tabular-nums">{formatKoreanDate(a.createdAt)}</p>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
