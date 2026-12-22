import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { X } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const formatAuthError = (err: unknown): string => {
  const msg = err instanceof Error ? err.message : '인증 처리에 실패했습니다.';
  if (msg.includes('operation-not-allowed')) {
    return 'Firebase 콘솔에서 이메일/비밀번호 로그인이 활성화되지 않았습니다. 위 Google 로그인을 이용해 주세요.';
  }
  if (msg.includes('email-already-in-use')) {
    return '이미 가입된 이메일입니다. Google 로그인 계정이면 위 Google 버튼을, 이메일 계정이면 로그인 탭을 이용해 주세요.';
  }
  if (msg.includes('invalid-credential') || msg.includes('wrong-password') || msg.includes('user-not-found')) {
    return '이메일 또는 비밀번호가 올바르지 않습니다. Google 계정으로 가입했다면 위 Google 버튼을 눌러 주세요.';
  }
  if (msg.includes('weak-password')) {
    return '비밀번호는 6자 이상으로 입력해 주세요.';
  }
  if (msg.includes('invalid-email')) {
    return '올바른 이메일 주소 형식이 아닙니다.';
  }
  if (msg.includes('unauthorized-domain')) {
    return '현재 도메인이 Firebase 승인된 도메인에 등록되지 않았습니다.';
  }
  if (msg.includes('popup-closed-by-user')) {
    return '로그인 창이 닫혔습니다. 다시 시도해 주세요.';
  }
  if (msg.includes('too-many-requests')) {
    return '시도 횟수가 많습니다. 잠시 후 다시 시도해 주세요.';
  }
  return msg;
};

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onNotify }) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleGoogle = async () => {
    setError('');
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onNotify('Google 계정으로 로그인되었습니다.');
      onClose();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
        onNotify('로그인되었습니다.');
        onClose();
      } else if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (nickname.trim()) {
          await updateProfile(cred.user, { displayName: nickname.trim() });
        }
        await sendEmailVerification(cred.user).catch(() => {});
        onNotify('회원가입이 완료되었습니다. 이메일 인증 메일을 확인해 주세요.');
        onClose();
      } else {
        await sendPasswordResetEmail(auth, email.trim());
        onNotify('비밀번호 재설정 메일을 발송했습니다.');
        setMode('login');
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#FFFFFF] border border-[#CBD5E1] rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-[#0F172A]">One.base 계정</h2>
            <p className="text-xs text-[#475569] mt-0.5">Everything Starts Here.</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-[#475569] hover:text-[#0F172A]">
            <X className="w-5 h-5" />
          </button>
        </div>

        <button
          onClick={handleGoogle}
          disabled={busy}
          className="w-full py-2.5 px-4 text-sm font-medium bg-[#4F46E5] text-white rounded-lg hover:bg-[#4338CA] transition-colors"
        >
          Google 계정으로 계속하기
        </button>

        <div className="flex items-center gap-3 text-xs text-[#64748B]">
          <div className="h-px flex-1 bg-[#E2E8F0]" />
          <span>또는 이메일</span>
          <div className="h-px flex-1 bg-[#E2E8F0]" />
        </div>

        <div className="flex gap-1 bg-[#F4F6FA] p-1 rounded-lg">
          {[
            { id: 'login', label: '로그인' },
            { id: 'signup', label: '회원가입' },
            { id: 'reset', label: '재설정' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setMode(t.id as 'login' | 'signup' | 'reset');
                setError('');
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md ${
                mode === t.id ? 'bg-[#EEF2F7] text-[#0F172A]' : 'text-[#475569]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'signup' && (
            <input
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="닉네임"
              required
              className="w-full px-3.5 py-2.5 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          )}
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="이메일 주소"
            required
            className="w-full px-3.5 py-2.5 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          />
          {mode !== 'reset' && (
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="비밀번호 (6자 이상)"
              required
              className="w-full px-3.5 py-2.5 text-sm bg-[#F4F6FA] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          )}
          {error && <p className="text-xs text-red-700 leading-relaxed">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 text-sm font-medium bg-[#EEF2F7] border border-[#CBD5E1] text-[#0F172A] rounded-lg hover:bg-[#E2E8F0] transition-colors"
          >
            {busy ? '처리 중...' : mode === 'login' ? '이메일로 로그인' : mode === 'signup' ? '계정 생성' : '재설정 메일 발송'}
          </button>
        </form>
      </div>
    </div>
  );
};
