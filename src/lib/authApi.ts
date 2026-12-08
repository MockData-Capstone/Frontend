import { api, endSession } from './api';
import { createOAuthAuthorizeUrl } from './oauth';
import type { MeResponse } from '../types';

// Backend AuthController/UserController 계약 기준. 실제 연동 검증 범위는 docs/api-integration.md 참고.

export interface SignUpRequest {
  email: string;
  password: string;
  nickname: string;
  // 백엔드 SignupRequest의 boolean 필드. 빠뜨리면 Jackson이 "null을 boolean에 못 넣는다"며
  // 400을 던진다(실측 확인) — 절대 optional로 두지 말 것.
  privacyAgreed: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthResponse {
  accessToken: string;
  accessTokenExpiresIn: number; // 초 단위
  tokenType: string; // "Bearer"
}

// AUTH-01 회원가입 — POST /api/auth/signup
// 실제 호출로 확인: 가입 성공(201) 응답에 토큰이 바로 온다. 별도 login() 호출 불필요.
export async function signUp(payload: SignUpRequest): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>('/api/auth/signup', payload);
  return data;
}

// AUTH-01 보조 — GET /api/auth/email-availability?email=
export async function checkEmailAvailability(email: string): Promise<boolean> {
  const { data } = await api.get<{ available: boolean }>(
    '/api/auth/email-availability',
    { params: { email } },
  );
  return data.available;
}

// AUTH-01·02 보조 — GET /api/users/nickname-availability?nickname=
export async function checkNicknameAvailability(nickname: string): Promise<boolean> {
  const { data } = await api.get<{ available: boolean }>(
    '/api/users/nickname-availability',
    { params: { nickname } },
  );
  return data.available;
}

// AUTH-04 내 정보 조회 — GET /api/users/me
export async function getMe(): Promise<MeResponse> {
  const { data } = await api.get<MeResponse>('/api/users/me');
  return data;
}

const LOGIN_TIMEOUT_MS = 10_000;

// AUTH-03 로그인 — POST /api/auth/login
export async function login(payload: LoginRequest): Promise<AuthResponse> {
  // 서버가 답을 주지 않아도 버튼이 '로그인 중'에 멈추지 않게 로그인에만 제한 시간을 둔다.
  const { data } = await api.post<AuthResponse>('/api/auth/login', payload, { timeout: LOGIN_TIMEOUT_MS });
  return data;
}

// AUTH-03 보조 — 쿠키의 재발급 토큰 폐기 및 클라이언트 세션 정리
export function logout(): Promise<void> {
  return endSession();
}

// AUTH-02 보조 — GET /api/auth/kakao/authorize-url
// 서버가 생성한 카카오 인가 URL을 반환한다. 앱 키를 FE에 두지 않기 위함.
export async function getKakaoAuthorizeUrl(): Promise<string> {
  // 가입/초대 화면도 같은 콜백을 쓰므로 로그인 화면과 동일하게 state를 저장한다.
  return createOAuthAuthorizeUrl('kakao');
}

// AUTH-02 카카오 로그인·가입 — POST /api/auth/kakao
// - LOGIN: 이미 가입한 회원 → tokens로 바로 로그인.
// - SIGNUP_REQUIRED: 처음 온 회원 → signup 정보로 가입 화면(개인정보 동의·닉네임)을 띄우고
//   signupSocial()로 가입을 마친다. signupToken은 10분 뒤 만료된다.
// 카카오 이메일은 선택 동의라 없어도 가입할 수 있다.
export interface SocialSignupInfo {
  signupToken: string;
  nickname: string | null; // 카카오 닉네임(기본값). 없을 수 있다.
  nicknameAvailable: boolean; // false면 새 닉네임을 입력받는다.
  email: string | null;
  profileImageUrl: string | null;
}

export type SocialLoginResult =
  | { status: 'LOGIN'; tokens: AuthResponse }
  | { status: 'SIGNUP_REQUIRED'; signup: SocialSignupInfo };

export async function exchangeKakaoCode(code: string): Promise<SocialLoginResult> {
  const { data } = await api.post<SocialLoginResult>('/api/auth/kakao', { code });
  return data;
}

export async function exchangeSocialCode(provider: 'kakao' | 'google', code: string): Promise<SocialLoginResult> {
  return (await api.post<SocialLoginResult>(`/api/auth/${provider}`, { code })).data;
}
export async function requestPasswordReset(email: string): Promise<void> {
  await api.post('/api/auth/password-reset/request', { email });
}
export async function confirmPasswordReset(token: string, newPassword: string): Promise<void> {
  await api.post('/api/auth/password-reset/confirm', { token, newPassword });
}

// AUTH-02 소셜 최초 가입 — POST /api/auth/signup/social (201 + 토큰)
// 409 DUPLICATE_NICKNAME: 닉네임 중복 / 401 INVALID_SIGNUP_TOKEN: 가입 토큰 만료 → 카카오 로그인부터 다시.
export async function signupSocial(payload: {
  signupToken: string;
  nickname: string;
  privacyAgreed: boolean;
}): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>('/api/auth/signup/social', payload);
  return data;
}

interface ErrorResponseData {
  code?: string;
  message?: string;
  errors?: { field: string; message: string }[];
  linkToken?: string;
  email?: string;
}

function getErrorData(err: unknown): ErrorResponseData | undefined {
  if (typeof err === 'object' && err !== null && 'response' in err) {
    return (err as { response?: { data?: ErrorResponseData } }).response?.data;
  }
  return undefined;
}

// 백엔드 에러 응답 { code, message } 에서 code를 꺼낸다.
export function getErrorCode(err: unknown): string | undefined {
  return getErrorData(err)?.code;
}

// 백엔드 message는 화면에 그대로 보여줄 문구다 (Backend docs/API/공통_규약.md). 응답이 없으면 fallback.
export function getErrorMessage(err: unknown, fallback: string): string {
  return getErrorData(err)?.message ?? fallback;
}

export interface FieldError {
  field: string;
  message: string;
}

// 로그인 실패 안내 (AUTH-03). 비밀번호 문제일 때만 그렇게 말한다 — 어느 쪽이 틀렸는지는 밝히지 않는다.
// 입력 형식 오류(INVALID_INPUT)는 화면이 칸별로 따로 보여 준다.
export function loginErrorMessage(err: unknown): string {
  if (getErrorCode(err) === 'INVALID_CREDENTIALS') return '이메일 또는 비밀번호가 올바르지 않습니다.';
  // 응답 자체가 없다: 인터넷 끊김, 서버 꺼짐, 제한 시간 초과
  if (!(err as { response?: unknown } | null)?.response) {
    return '서버에 연결할 수 없어요. 인터넷 연결을 확인한 뒤 다시 시도해주세요.';
  }
  return '지금은 로그인할 수 없어요. 잠시 후 다시 시도해주세요.';
}

// code가 INVALID_INPUT일 때만 내려오는 필드별 검증 에러. 그 외엔 빈 배열.
export function getFieldErrors(err: unknown): FieldError[] {
  return getErrorData(err)?.errors ?? [];
}

export interface AccountLinkRequiredInfo {
  linkToken: string;
  email: string;
}

// 409 ACCOUNT_LINK_REQUIRED 응답에서 연동에 필요한 정보를 꺼낸다. 아니면 null.
export function getAccountLinkInfo(err: unknown): AccountLinkRequiredInfo | null {
  if (getErrorCode(err) !== 'ACCOUNT_LINK_REQUIRED') return null;
  const data = getErrorData(err);
  if (!data?.linkToken || !data.email) return null;
  return { linkToken: data.linkToken, email: data.email };
}

// AUTH-08 소셜 계정 연동 확인 — POST /api/auth/{provider}/link (백엔드 구현 확인됨)
export async function linkSocialAccount(
  provider: 'kakao' | 'google',
  linkToken: string,
  password: string,
): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>(`/api/auth/${provider}/link`, {
    linkToken,
    password,
  });
  return data;
}
