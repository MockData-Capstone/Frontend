import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../app/providers/useAuth';
import Avatar from '../components/Avatar';
import Dialog from '../components/Dialog';
import Header from '../components/Header';
import LoadState from '../components/LoadState';
import NicknameHint from '../components/NicknameHint';
import ProfileCropDialog from '../components/ProfileCropDialog';
import { useToast } from '../components/Toast/useToast';
import { useNicknameAvailability } from '../hooks/useNicknameAvailability';
import { validateNewPassword, validateProfileImage } from '../lib/accountValidation';
import { getErrorCode, getErrorMessage } from '../lib/authApi';
import { cropToBlob, type CropArea } from '../lib/cropImage';
import { beginOAuth } from '../lib/oauth';
import { POLICY_DOCS, POLICY_INFO } from '../lib/policy';
import {
  changePassword,
  linkSocialAccount,
  resetProfileImage,
  updateNickname,
  updateProfileImage,
  withdraw,
} from '../lib/userApi';
import type { MeResponse } from '../types';
import './Account.css';

// 12 내 정보 · 탈퇴 (UI v0.4.3, AUTH-04·05·06·08)
// 2026-12-06 Figma 개선안: PC에서 프로필 | 계정 정보(연동, 이메일, 비밀번호 변경 팝업, 로그아웃) 두 열,
// 아래에 약관 및 정책 한 줄, 맨 아래 회원 탈퇴. 900px 이하에서는 한 열로 쌓는다.
export default function Account() {
  const { me, meFailed, reloadMe } = useAuth();
  if (!me) {
    return (
      <div className="page account-page">
        <Header />
        <LoadState status={meFailed ? 'error' : 'loading'} onRetry={reloadMe} />
      </div>
    );
  }
  // 입력칸 초기값(닉네임)이 받은 정보로 정해지도록, 본문은 내 정보가 온 뒤에 그린다
  return <AccountContent key={me.id} me={me} />;
}

function AccountContent({ me }: { me: MeResponse }) {
  const { updateMe, signOut } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const fileRef = useRef<HTMLInputElement>(null);
  const [nickname, setNickname] = useState(me.nickname);
  const [savingProfile, setSavingProfile] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  // 자르기 팝업에 띄울 사진(브라우저 안 임시 주소)과 팝업 안 오류
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [cropError, setCropError] = useState<string | null>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  // 탈퇴 팝업의 "안내를 확인했어요" 체크 — 체크해야 [탈퇴하기]가 켜진다
  const [withdrawChecked, setWithdrawChecked] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  // 탈퇴 실패 안내는 팝업 안 [탈퇴하기] 바로 위에 띄운다 (팝업을 닫으면 안내를 놓친다)
  const [withdrawError, setWithdrawError] = useState<{ message: string; needsHandoff: boolean } | null>(null);

  const trimmed = nickname.trim();
  const nicknameChanged = trimmed !== me.nickname;
  const availability = useNicknameAvailability(nicknameChanged ? nickname : '');

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (trimmed.length < 2 || trimmed.length > 20) {
      setProfileError('닉네임은 2~20자로 입력해주세요.');
      return;
    }
    if (availability === 'unavailable') {
      setProfileError('이미 사용 중인 닉네임이에요.');
      return;
    }
    setSavingProfile(true);
    setProfileError(null);
    try {
      updateMe(await updateNickname(trimmed));
      showToast('프로필을 저장했어요.');
    } catch (err) {
      setProfileError(getErrorMessage(err, '프로필을 저장하지 못했어요.'));
    } finally {
      setSavingProfile(false);
    }
  };

  // 사진을 고르면 바로 올리지 않고 자르기 팝업을 연다 (AUTH-05)
  const changePhoto = (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    const invalid = validateProfileImage(file);
    if (invalid) {
      setProfileError(invalid);
      return;
    }
    setProfileError(null);
    setCropError(null);
    setCropSrc(URL.createObjectURL(file));
  };

  const closeCrop = () => {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
    setCropError(null);
  };

  // 고른 영역만 잘라 올린다. 실패하면 팝업을 열어 둔 채 안내해 다시 시도할 수 있게 한다.
  const uploadCropped = async (area: CropArea) => {
    if (!cropSrc) return;
    setPhotoBusy(true);
    setCropError(null);
    try {
      const blob = await cropToBlob(cropSrc, area);
      updateMe(await updateProfileImage(blob));
      closeCrop();
      showToast('프로필 사진을 바꿨어요.');
    } catch (err) {
      setCropError(getErrorMessage(err, '사진을 올리지 못했어요.'));
    } finally {
      setPhotoBusy(false);
    }
  };

  const resetPhoto = async () => {
    setPhotoBusy(true);
    setProfileError(null);
    try {
      updateMe(await resetProfileImage());
      showToast('기본 이미지로 바꿨어요.');
    } catch (err) {
      setProfileError(getErrorMessage(err, '기본 이미지로 바꾸지 못했어요.'));
    } finally {
      setPhotoBusy(false);
    }
  };

  const doWithdraw = async () => {
    setWithdrawing(true);
    setWithdrawError(null);
    try {
      await withdraw();
      await signOut().catch(() => {});
      navigate('/', { replace: true });
    } catch (err) {
      const needsHandoff = getErrorCode(err) === 'HOST_DELEGATION_REQUIRED';
      setWithdrawError({
        message: needsHandoff
          ? '호스트인 그룹에 다른 멤버가 있어 탈퇴할 수 없어요. 그룹 설정에서 호스트를 넘긴 뒤 다시 탈퇴해주세요.'
          : getErrorMessage(err, '탈퇴하지 못했어요.'),
        needsHandoff,
      });
    } finally {
      setWithdrawing(false);
    }
  };

  const linkState = location.state as { linkProvider?: 'kakao'; code?: string } | null;

  return (
    <div className="page account-page">
      <Header />
      <main className="account-page__main">
        <div className="page-head account-page__head">
          <h1 className="page-head__title">마이페이지</h1>
          <p className="page-head__desc">프로필과 계정 정보를 확인하고 관리하세요.</p>
        </div>

        <div className="account-page__grid">
        <section className="card account-card" aria-labelledby="profile-title">
          <h2 id="profile-title" className="card__subtitle account-card__title">
            프로필
          </h2>
          <form onSubmit={saveProfile} noValidate>
            <div className="account-card__photo">
              <span className="account-card__avatar">
                <Avatar nickname={me.nickname} profileImageUrl={me.profileImageUrl} />
              </span>
              <button
                type="button"
                className="button button--outline"
                onClick={() => fileRef.current?.click()}
                disabled={photoBusy}
              >
                사진 변경
              </button>
              <button
                type="button"
                className="button button--secondary"
                onClick={() => void resetPhoto()}
                disabled={photoBusy || !me.profileImageUrl}
              >
                기본 이미지로
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                aria-label="프로필 사진 파일"
                onChange={(event) => changePhoto(event.target.files?.[0])}
              />
            </div>
            <label className="field account-card__field">
              <span className="field__label">닉네임</span>
              <input
                className="field__input"
                value={nickname}
                maxLength={20}
                onChange={(event) => setNickname(event.target.value)}
                aria-invalid={availability === 'unavailable'}
              />
              {nicknameChanged && <NicknameHint status={availability} />}
            </label>
            {profileError && (
              <p className="field__error" role="alert">
                {profileError}
              </p>
            )}
            <button
              type="submit"
              className="button button--primary account-card__save"
              disabled={savingProfile || !nicknameChanged || availability === 'checking'}
            >
              {savingProfile ? '저장 중…' : '프로필 저장'}
            </button>
          </form>
        </section>

        <AccountInfo linkState={linkState} />
        </div>

        <section className="card account-policy" aria-labelledby="policy-title">
          <div className="account-policy__head">
            <h2 id="policy-title" className="card__subtitle account-policy__title">
              약관 및 정책
            </h2>
            <p className="account-policy__version">
              버전 {POLICY_INFO.version} · 시행일 {POLICY_INFO.effectiveDate}
            </p>
          </div>
          <div className="account-policy__links">
            <Link to={POLICY_DOCS.terms.path} className="account-policy__link">
              {POLICY_DOCS.terms.title}
            </Link>
            <span className="account-policy__divider" aria-hidden="true" />
            <Link to={POLICY_DOCS.privacy.path} className="account-policy__link">
              {POLICY_DOCS.privacy.title}
            </Link>
          </div>
        </section>

        <section className="account-withdraw" aria-labelledby="withdraw-title">
          <div className="account-withdraw__text">
            <h2 id="withdraw-title" className="account-withdraw__title">
              회원 탈퇴
            </h2>
            <p className="account-card__desc account-withdraw__desc">
              탈퇴하면 계정과 프로필이 바로 지워지고(이메일·가입일 등 일부는 1년 보관), 보낸 대화는 내용 없이 '탈퇴한 사용자의 메시지'로 남아요. 다른 멤버가 있는
              그룹의 호스트라면 먼저 호스트를 넘겨주세요.
            </p>
          </div>
          <button
            type="button"
            className="button button--outline account-withdraw__button"
            onClick={() => {
              setWithdrawChecked(false);
              setWithdrawError(null);
              setWithdrawOpen(true);
            }}
          >
            회원 탈퇴
          </button>
        </section>
      </main>

      <ProfileCropDialog
        imageSrc={cropSrc}
        busy={photoBusy}
        error={cropError}
        onConfirm={(area) => void uploadCropped(area)}
        onClose={closeCrop}
      />

      <Dialog
        open={withdrawOpen}
        title="정말 탈퇴할까요?"
        description="탈퇴하면 되돌릴 수 없어요."
        confirmLabel="탈퇴하기"
        busyLabel="탈퇴하는 중"
        tone="danger"
        busy={withdrawing}
        confirmDisabled={!withdrawChecked}
        onConfirm={() => void doWithdraw()}
        onClose={() => setWithdrawOpen(false)}
      >
        {/* 지워지는 정보와 남는 정보 (개인정보 처리방침 제3조와 같은 내용) */}
        <div className="withdraw-info">
          <p className="withdraw-info__title">바로 지워져요</p>
          <ul>
            <li>계정(이메일·닉네임·비밀번호)과 프로필 사진</li>
            <li>카카오 연결, 내 투표, 알림, 내가 녹화한 집보기 영상</li>
            <li>나 혼자 있는 그룹과 그 그룹의 모든 기록</li>
          </ul>
          <p className="withdraw-info__title">1년 뒤 지워져요</p>
          <ul>
            <li>이메일, 로그인 방법, 가입일, 탈퇴일: 문의·분쟁 대응을 위해 따로 보관해요</li>
          </ul>
          <p className="withdraw-info__title">그룹에 남아요</p>
          <ul>
            <li>내가 보낸 대화: 내용이 지워지고 '탈퇴한 사용자의 메시지'로 표시돼요</li>
            <li>내가 추가한 후보지: 추가한 사람 표시 없이 남아요</li>
            <li>집보기 기록과 조건을 마지막으로 고친 사람의 닉네임: 그룹이 삭제될 때 함께 지워져요</li>
          </ul>
          <label className="withdraw-info__check">
            <input
              type="checkbox"
              checked={withdrawChecked}
              onChange={(event) => setWithdrawChecked(event.target.checked)}
              disabled={withdrawing}
            />
            <span>안내를 확인했고 탈퇴에 동의해요</span>
          </label>
          <Link to={`${POLICY_DOCS.privacy.path}#privacy-retention`} className="withdraw-info__link">
            개인정보 처리방침에서 자세히 보기
          </Link>
          {withdrawError && (
            <div className="withdraw-info__error" role="alert">
              <p>{withdrawError.message}</p>
              {withdrawError.needsHandoff && (
                <Link to="/workspaces" className="withdraw-info__error-link">
                  내 그룹 보러 가기
                </Link>
              )}
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}

function AccountInfo({ linkState }: { linkState: { linkProvider?: 'kakao'; code?: string } | null }) {
  const { me, updateMe, signOut } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [pwOpen, setPwOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkCode, setLinkCode] = useState<string | null>(linkState?.code ?? null);
  const [linkPassword, setLinkPassword] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  // 연결용 code는 한 번만 쓰므로 주소의 state를 지워 새로고침해도 다시 쓰지 않게 한다
  useEffect(() => {
    if (linkState?.code) navigate('/account', { replace: true, state: null });
  }, [linkState, navigate]);

  if (!me) return null;
  const kakao = me.providers.includes('KAKAO');
  const google = me.providers.includes('GOOGLE');
  const local = me.providers.includes('LOCAL') || me.hasPassword;
  const linked = [kakao && '카카오', google && '구글'].filter(Boolean).join(' · ');

  const openPassword = () => {
    setCurrent('');
    setNext('');
    setConfirm('');
    setPwError(null);
    setPwOpen(true);
  };

  // AUTH-05: 현재 비밀번호 + 새 비밀번호. 규칙은 가입 화면과 같은 validateNewPassword
  const submitPassword = async () => {
    const invalid = !current ? '현재 비밀번호를 입력해주세요.' : validateNewPassword(next, confirm);
    if (invalid) {
      setPwError(invalid);
      return;
    }
    setBusy(true);
    setPwError(null);
    try {
      updateMe(await changePassword(current, next));
      showToast('비밀번호를 바꿨어요.');
      setPwOpen(false);
    } catch (err) {
      setPwError(getErrorMessage(err, '비밀번호를 바꾸지 못했어요.'));
    } finally {
      setBusy(false);
    }
  };

  const submitLink = async (event: FormEvent) => {
    event.preventDefault();
    if (!linkCode) return;
    setBusy(true);
    setLinkError(null);
    try {
      updateMe(await linkSocialAccount('kakao', linkCode, linkPassword));
      showToast('카카오 계정을 연결했어요.');
      setLinkCode(null);
    } catch (err) {
      setLinkError(getErrorMessage(err, '카카오 계정을 연결하지 못했어요. 처음부터 다시 시도해주세요.'));
    } finally {
      setBusy(false);
    }
  };

  const startLink = async () => {
    try {
      await beginOAuth('kakao', 'link');
    } catch (err) {
      setLinkError(getErrorMessage(err, '카카오 연결을 시작하지 못했어요.'));
    }
  };

  const logout = async () => {
    navigate('/', { replace: true });
    try {
      await signOut();
    } catch {
      showToast('로그아웃하지 못했어요. 연결을 확인하고 다시 시도해주세요.');
    }
  };

  return (
    <section className="card account-card" aria-labelledby="account-info-title">
      <h2 id="account-info-title" className="card__subtitle account-card__title">
        계정 정보
      </h2>

      <div className="account-info__row">
        <span className="account-info__label">계정 연동</span>
        <span className="account-info__value">
          {linked ? (
            <>
              {kakao && <span className="account-info__kakao" aria-hidden="true">TALK</span>}
              {linked} 연동
            </>
          ) : (
            '연동 없음'
          )}
        </span>
        {local && !kakao && !linkCode && (
          <button type="button" className="button button--outline button--sm" onClick={() => void startLink()}>
            카카오 연결
          </button>
        )}
      </div>
      {linkCode && (
        <form className="account-card__subform" onSubmit={submitLink}>
          <p className="account-card__desc">카카오 계정을 연결하려면 지금 비밀번호를 입력해주세요.</p>
          <label className="field">
            <span className="field__label">비밀번호</span>
            <input
              className="field__input"
              type="password"
              autoComplete="current-password"
              value={linkPassword}
              onChange={(event) => setLinkPassword(event.target.value)}
            />
          </label>
          {linkError && (
            <p className="field__error" role="alert">
              {linkError}
            </p>
          )}
          <button type="submit" className="button button--primary button--block" disabled={busy || !linkPassword}>
            연결하기
          </button>
        </form>
      )}
      {!linkCode && linkError && (
        <p className="field__error" role="alert">
          {linkError}
        </p>
      )}

      {/* 이메일은 표시만 한다. 등록·수정은 API가 없어 이번 개선 범위에서 뺐다 (2026-12-07) */}
      <div className="account-info__row account-info__row--stack">
        <span className="account-info__label">{local ? '아이디(이메일)' : '이메일'}</span>
        <span className="account-info__value account-info__value--plain">{me.email ?? '등록된 이메일 없음'}</span>
      </div>

      <div className="account-info__row account-info__row--stack">
        <span className="account-info__label">비밀번호</span>
        {me.hasPassword ? (
          <button type="button" className="button button--outline account-info__action" onClick={openPassword}>
            비밀번호 변경
          </button>
        ) : (
          <span className="account-card__desc account-info__note">
            {kakao ? '카카오' : '소셜'} 로그인 전용 계정은 ZIPFIT 비밀번호가 없어요.
          </span>
        )}
      </div>

      <button type="button" className="button button--secondary button--block account-info__logout" onClick={() => void logout()}>
        로그아웃
      </button>

      <Dialog
        open={pwOpen}
        title="비밀번호 변경"
        description="지금 비밀번호와 새 비밀번호를 입력해 주세요."
        confirmLabel="변경 내용 저장"
        busyLabel="바꾸는 중"
        busy={busy}
        confirmDisabled={!current || !next || !confirm}
        onConfirm={() => void submitPassword()}
        onClose={() => setPwOpen(false)}
      >
        <form
          className="account-password"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submitPassword();
          }}
        >
          <label className="field">
            <span className="field__label">현재 비밀번호</span>
            <input
              className="field__input"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field__label">새 비밀번호</span>
            <input
              className="field__input"
              type="password"
              autoComplete="new-password"
              placeholder="영문·숫자를 포함해 8자 이상"
              value={next}
              onChange={(event) => setNext(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field__label">새 비밀번호 확인</span>
            <input
              className="field__input"
              type="password"
              autoComplete="new-password"
              placeholder="같은 비밀번호 다시 입력"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
          </label>
          <p className="field__hint account-password__hint">비밀번호 규칙은 가입 화면과 같아요.</p>
          {pwError && (
            <p className="field__error" role="alert">
              {pwError}
            </p>
          )}
          {/* Enter로 제출 */}
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </Dialog>
    </section>
  );
}
