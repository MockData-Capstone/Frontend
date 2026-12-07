import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../app/providers/useAuth';
import { useWorkspace } from '../app/providers/useWorkspace';
import { useWorkspaceMessages } from '../app/providers/useWorkspaceSocket';
import { useToast } from '../components/Toast/useToast';
import { useGroupConditions } from '../hooks/useGroupConditions';
import { convertArea, type AreaUnit } from '../lib/area';
import { getErrorCode, getErrorMessage } from '../lib/authApi';
import { acceptSuggestion, getSuggestions } from '../lib/conditionApi';
import { conditionSummaryLines, formatInputNumber, roomTypeLabel } from '../lib/conditionFormat';
import { getListingLinks, safeExternalUrl } from '../lib/listingApi';
import { formatExactTime } from '../lib/relativeTime';
import type { HouseCondition, ListingCondition, ListingLinks, RoomType, Suggestion } from '../types/search';
import { badgeNumber } from './candidates/format';
import { useWorkspaceCandidates } from './search/useWorkspaceCandidates';
import './WorkspaceSettings.css';
import './Conditions.css';

const ROOMS: RoomType[] = ['ONE_ROOM', 'TWO_ROOM', 'THREE_ROOM_OR_MORE'];
const CONDITION_NAMES: Record<ListingCondition, string> = {
  LOCATION: '위치',
  DEPOSIT: '보증금',
  MONTHLY_RENT: '월세',
  ROOM_TYPE: '방 구조',
  AREA: '면적',
};

// 단위를 전환해도 사용자가 마지막으로 입력한 원본은 그대로 둔다.
type AreaInput = { text: string; unit: AreaUnit };

type Form = Record<'depositMin' | 'depositMax' | 'monthlyRentMin' | 'monthlyRentMax', string> & {
  areaMin: AreaInput;
  areaMax: AreaInput;
  roomType: RoomType | null;
  avoidSlope: boolean;
  needVehicleAccess: boolean;
};

const toText = (v: number | null) => (v === null ? '' : String(v));
const toNumber = (v: string) => (v.trim() === '' ? null : Number(v.replace(/,/g, '')));
const areaNumber = (input: AreaInput, unit: AreaUnit) => {
  const value = toNumber(input.text);
  return value === null ? null : convertArea(value, input.unit, unit);
};

function toForm(c: HouseCondition): Form {
  return {
    depositMin: toText(c.depositMin),
    depositMax: toText(c.depositMax),
    monthlyRentMin: toText(c.monthlyRentMin),
    monthlyRentMax: toText(c.monthlyRentMax),
    areaMin: { text: toText(c.areaMin), unit: '㎡' },
    areaMax: { text: toText(c.areaMax), unit: '㎡' },
    roomType: c.roomType,
    avoidSlope: c.avoidSlope === true,
    needVehicleAccess: c.needVehicleAccess === true,
  };
}

function fromForm(f: Form): HouseCondition {
  return {
    depositMin: toNumber(f.depositMin),
    depositMax: toNumber(f.depositMax),
    monthlyRentMin: toNumber(f.monthlyRentMin),
    monthlyRentMax: toNumber(f.monthlyRentMax),
    areaMin: areaNumber(f.areaMin, '㎡'),
    areaMax: areaNumber(f.areaMax, '㎡'),
    roomType: f.roomType,
    avoidSlope: f.avoidSlope ? true : null,
    needVehicleAccess: f.needVehicleAccess ? true : null,
  };
}

// 10 조건 확정 · 매물 검색 링크 (UI v0.4.3, COND-01~03, REC-03, LINK-01·02)
// 왼쪽: 우리 조건 — AI 추출값(초안)을 검토·수정해 확정, 확정 후에는 수정해 변경 저장. 추가 제안(10-P) 수락.
// 오른쪽: 후보지를 골라 외부 매물 플랫폼 링크(확정 전에는 비활성) → [집보기 준비하기]
// 2026-12-06 Figma 개선안: 항목을 제목(보증금·월세)과 최소/최대 보조 라벨로 묶고, 금액 쉼표·면적 소수 둘째 자리로 표시한다.
export default function Conditions() {
  const { workspace } = useWorkspace();
  const { me } = useAuth();
  const { showToast } = useToast();
  const conditions = useGroupConditions(workspace.id);
  const { candidates } = useWorkspaceCandidates(workspace.id, me?.id ?? null);
  const [form, setForm] = useState<Form | null>(null);
  const [areaUnit, setAreaUnit] = useState<AreaUnit>('㎡');
  const [baseKey, setBaseKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [accepting, setAccepting] = useState<Suggestion['type'] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [listingResult, setListingResult] = useState<{
    key: string;
    links: ListingLinks | null;
    error: string | null;
  } | null>(null);

  // 서버 값이 바뀌면(첫 로드, 다른 멤버의 확정·수정, 제안 수락) 입력 칸을 다시 채운다
  const serverKey = conditions.loaded ? JSON.stringify(conditions.current) : null;
  if (serverKey !== null && serverKey !== baseKey) {
    setBaseKey(serverKey);
    setForm(toForm(conditions.current));
  }

  const loadSuggestions = () =>
    getSuggestions(workspace.id)
      .then(setSuggestions)
      .catch(() => setSuggestions([]));
  useEffect(() => {
    void loadSuggestions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.id]);
  useWorkspaceMessages((message) => {
    if (['CONDITION_SUGGESTION_ACCEPTED', 'RECOMMENDATION_COMPLETED', 'CANDIDATE_UPDATED', 'CANDIDATE_ADDED'].includes(message.type)) {
      void loadSuggestions();
    }
  });

  const selectedCandidate = candidates?.find((candidate) => candidate.candidateId === selected) ?? candidates?.[0];
  const candidateId = selectedCandidate?.candidateId ?? null;
  const linksKey = conditions.confirmed && candidateId !== null
    ? JSON.stringify([workspace.id, candidateId, conditions.confirmed])
    : null;
  const currentListing = listingResult?.key === linksKey ? listingResult : null;

  // 확정 조건과 고른 후보지로 외부 매물 링크를 받는다 (조건을 바꾸면 링크도 다시 받는다)
  useEffect(() => {
    if (!linksKey || candidateId === null) return;
    let cancelled = false;
    getListingLinks(workspace.id, candidateId)
      .then((data) => {
        if (cancelled) return;
        setListingResult({ key: linksKey, links: data, error: null });
      })
      .catch((err) => {
        if (cancelled) return;
        setListingResult({
          key: linksKey,
          links: null,
          error: getErrorCode(err) === 'CONDITION_REQUIRED'
            ? '조건을 확정하면 매물 검색 링크를 열 수 있어요.'
            : getErrorMessage(err, '매물 검색 링크를 만들지 못했어요.'),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [workspace.id, candidateId, linksKey]);

  if (!form) {
    return (
      <div className="conditions-page">
        <p className="conditions-page__status">{conditions.error ?? '불러오는 중…'}</p>
      </div>
    );
  }

  const formCondition = fromForm(form);
  const dirty = (Object.keys(formCondition) as (keyof HouseCondition)[])
    .some((key) => formCondition[key] !== conditions.current[key]);
  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      await conditions.save(formCondition);
      showToast(conditions.confirmed ? '조건 변경을 저장했어요.' : '조건을 확정했어요. 모든 멤버에게 공유돼요.');
    } catch (err) {
      setFormError(getErrorMessage(err, err instanceof Error ? err.message : '조건을 저장하지 못했어요.'));
    } finally {
      setSaving(false);
    }
  };

  const accept = async (type: Suggestion['type']) => {
    setAccepting(type);
    try {
      // 조건을 확정한 그룹은 수락하는 즉시 그룹 조건이 바뀐다. 확정 전이면 초안에만 들어간다.
      const wasConfirmed = conditions.confirmed !== null;
      setSuggestions(await acceptSuggestion(workspace.id, type));
      await conditions.reload();
      showToast(
        wasConfirmed
          ? '제안을 그룹 조건에 반영했어요. 모든 멤버에게 공유돼요.'
          : '제안을 조건에 넣었어요. 검토 후 확정해주세요.',
      );
    } catch (err) {
      showToast(getErrorMessage(err, '제안을 수락하지 못했어요.'));
    } finally {
      setAccepting(null);
    }
  };

  const confirmed = conditions.confirmed;
  const pendingSuggestions = suggestions.filter((s) => !s.accepted);
  const summary = conditionSummaryLines(confirmed ?? formCondition, areaUnit);
  const links = currentListing?.links;
  const linksError = currentListing?.error;
  let linksHint: string | null = null;
  if (!selectedCandidate && candidates !== null) linksHint = '후보지를 먼저 선택해 주세요.';
  else if (selectedCandidate && !confirmed) linksHint = '조건을 확정하면 매물 검색 링크를 열 수 있어요.';
  else if (linksKey && !currentListing) linksHint = '매물 검색 링크를 불러오는 중이에요.';

  return (
    <div className="conditions-page">
      <div className="page-head">
        <h1 className="page-head__title">우리 조건</h1>
        <p className="page-head__desc">
          {confirmed
            ? '확정한 조건이에요. 수정한 뒤 변경 사항을 저장해 주세요.'
            : '멤버가 AI 초기값을 검토·수정한 뒤 확정하면, 조건이 그룹에 공유돼요.'}
        </p>
      </div>

      <div className="conditions-page__grid">
        <section className="card" aria-label="우리 조건 입력">
          {!confirmed && <p className="conditions-form__state">AI 추출값을 검토·수정한 뒤 확정해요.</p>}

          {pendingSuggestions.length > 0 && (
            <ul className="suggestions" aria-label="AI 추가 제안">
              {pendingSuggestions.map((s) => (
                <li key={s.type} className="suggestions__item">
                  <div>
                    <p className="suggestions__title">ZIPFIT AI · 추가 제안</p>
                    <p className="suggestions__message">{s.message}</p>
                    {s.evidence.length > 0 && (
                      <p className="suggestions__evidence">
                        근거: {s.evidence.map((e) => `${e.candidateName} ${e.detail}`).join(' · ')}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    className="button button--outline button--sm"
                    onClick={() => void accept(s.type)}
                    disabled={accepting !== null}
                  >
                    {accepting === s.type ? '넣는 중…' : '제안 수락'}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={submit} noValidate>
            <fieldset className="conditions-form__group">
              <legend className="conditions-form__legend">보증금 (만원)</legend>
              <div className="form-grid">
                <NumberField label="최소" name="보증금 최소 (만 원)" value={form.depositMin} onChange={(v) => set('depositMin', v)} />
                <NumberField label="최대" name="보증금 최대 (만 원)" value={form.depositMax} onChange={(v) => set('depositMax', v)} />
              </div>
            </fieldset>
            <fieldset className="conditions-form__group">
              <legend className="conditions-form__legend">월세 (만원)</legend>
              <div className="form-grid">
                <NumberField label="최소" name="월세 최소 (만 원)" value={form.monthlyRentMin} onChange={(v) => set('monthlyRentMin', v)} />
                <NumberField label="최대" name="월세 최대 (만 원)" value={form.monthlyRentMax} onChange={(v) => set('monthlyRentMax', v)} />
              </div>
            </fieldset>
            <fieldset className="conditions-form__rooms">
              <legend className="conditions-form__legend">방 구조</legend>
              <div className="segmented">
                {ROOMS.map((room) => (
                  <button
                    key={room}
                    type="button"
                    className="segmented__item"
                    aria-pressed={form.roomType === room}
                    onClick={() => set('roomType', form.roomType === room ? null : room)}
                  >
                    {roomTypeLabel(room)}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="conditions-form__area-heading">
              <span className="conditions-form__legend">면적</span>
              <div className="conditions-form__area-units" role="group" aria-label="면적 단위">
                {(['㎡', '평'] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    className="conditions-form__area-unit"
                    aria-pressed={areaUnit === unit}
                    onClick={() => setAreaUnit(unit)}
                  >
                    {unit}
                  </button>
                ))}
              </div>
            </div>
            <div className="form-grid">
              <AreaField label="최소" name="최소 면적" input={form.areaMin} unit={areaUnit} onChange={(value) => set('areaMin', value)} />
              <AreaField label="최대" name="최대 면적" input={form.areaMax} unit={areaUnit} onChange={(value) => set('areaMax', value)} />
            </div>
            <div className="conditions-form__checks">
              <label>
                <input type="checkbox" checked={form.avoidSlope} onChange={(e) => set('avoidSlope', e.target.checked)} />
                오르막 피하기
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={form.needVehicleAccess}
                  onChange={(e) => set('needVehicleAccess', e.target.checked)}
                />
                차량 진입 필요
              </label>
            </div>
            {formError && (
              <p className="field__error" role="alert">
                {formError}
              </p>
            )}
            <button
              type="submit"
              className="button button--primary button--lg button--block"
              disabled={saving || (confirmed !== null && !dirty)}
            >
              {saving ? '저장 중…' : confirmed ? '변경 저장' : '조건 확정'}
            </button>
            {confirmed && (
              <p className="conditions-form__meta">
                최종 수정: {confirmed.lastModifiedBy.nickname} · {formatExactTime(confirmed.updatedAt)}
              </p>
            )}
          </form>
        </section>

        <section className="card" aria-labelledby="where-title">
          <h2 id="where-title" className="card__title">
            어느 후보지에서 찾을까요?
          </h2>
          {candidates === null && <p className="field__hint">불러오는 중…</p>}
          {candidates?.length === 0 && (
            <p className="notice">
              아직 후보지가 없어요. <Link to={`/workspaces/${workspace.id}/search`}>함께 찾기</Link>에서 추천 위치를 후보지로 추가해 주세요.
            </p>
          )}
          <div className="candidate-picker" role="radiogroup" aria-label="매물을 찾을 후보지">
            {candidates?.map((c, i) => (
              <button
                key={c.candidateId}
                type="button"
                role="radio"
                aria-checked={c.candidateId === candidateId}
                className="candidate-picker__item"
                onClick={() => setSelected(c.candidateId)}
              >
                <span className={`letter-badge${c.candidateId === candidateId ? ' letter-badge--outline' : ''}`}>
                  {badgeNumber(i)}
                </span>
                {c.name}
              </button>
            ))}
          </div>

          <h3 className="card__subtitle conditions-links__title">외부 매물 플랫폼</h3>
          {(selectedCandidate || summary.money || summary.layout || summary.options) && (
            <div className="conditions-links__summary">
              {selectedCandidate && (
                <p className="conditions-links__line conditions-links__line--strong">
                  선택한 후보 · {selectedCandidate.name}
                </p>
              )}
              {summary.money && <p className="conditions-links__line">{summary.money}</p>}
              {summary.layout && <p className="conditions-links__line">{summary.layout}</p>}
              {summary.options && <p className="conditions-links__line conditions-links__line--sub">{summary.options}</p>}
            </div>
          )}
          {linksHint && <p id="listing-links-hint" className="conditions-links__hint" role="status">{linksHint}</p>}
          <div className="conditions-links" role="group" aria-label="매물 플랫폼 링크" aria-describedby={linksHint ? 'listing-links-hint' : undefined}>
            {(links?.links ?? [{ site: 'naver', siteName: '네이버부동산' }, { site: 'dabang', siteName: '다방' }]).map((link) => {
              const url = 'url' in link ? safeExternalUrl(link.url) : null;
              // 사이트마다 검색 주소에 넣지 못한 조건이 달라서, 직접 설정 안내를 그 사이트 버튼 바로 밑에 둔다.
              const excluded = 'excludedConditions' in link ? link.excludedConditions : [];
              const hintId = `listing-link-excluded-${link.site}`;
              const button = url ? (
                <a
                  className="button button--outline button--lg button--block"
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-describedby={excluded.length > 0 ? hintId : undefined}
                >
                  {link.siteName}에서 보기 ↗
                </a>
              ) : (
                <button
                  type="button"
                  className="button button--outline button--lg button--block"
                  disabled
                >
                  {link.siteName}에서 보기 ↗
                </button>
              );
              return (
                <div key={link.site} className="conditions-links__item">
                  {button}
                  {excluded.length > 0 && (
                    <p id={hintId} className="field__hint conditions-links__excluded">
                      {excluded.map((c) => CONDITION_NAMES[c]).join('·')}은(는) {link.siteName}에서 직접 선택해주세요
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          {linksError && (
            <p className="field__error" role="alert">
              {linksError}
            </p>
          )}
          <p className="notice conditions-links__notice">
            ZIPFIT은 매물을 직접 수집하지 않아요. 지원되는 조건이 검색에 반영되며, 나머지는 이동한 사이트에서 확인해주세요.
          </p>
          {/* TOUR-10 고른 후보지를 집보기 준비 화면의 첫 선택으로 넘긴다 */}
          <Link
            to={`/workspaces/${workspace.id}/tour/ready${candidateId === null ? '' : `?candidateId=${candidateId}`}`}
            className="button button--outline button--lg button--block"
          >
            집보기 준비하기
          </Link>
        </section>
      </div>
    </div>
  );
}

const areaDisplay = new Intl.NumberFormat('ko-KR', { useGrouping: false, maximumFractionDigits: 2 });

function AreaField({ label, name, input, unit, onChange }: {
  label: string;
  name: string;
  input: AreaInput;
  unit: AreaUnit;
  onChange: (value: AreaInput) => void;
}) {
  const displayed = areaNumber(input, unit);

  return (
    <NumberField
      label={label}
      name={`${name} (${unit})`}
      value={input.unit === unit ? input.text : displayed === null ? '' : areaDisplay.format(displayed)}
      onChange={(text) => onChange({ text, unit })}
      decimal
    />
  );
}

// 화면에는 보조 라벨(최소·최대)만 보이고, 화면 낭독기에는 name(예: 보증금 최소 (만 원))을 읽어 준다.
// 입력 중에는 원본 값을, 칸을 벗어나면 쉼표(금액)·소수 둘째 자리(면적)로 정리한 값을 보여 준다. 저장 값은 바꾸지 않는다.
function NumberField({
  label,
  name,
  value,
  onChange,
  decimal = false,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  decimal?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <label className="field">
      <span className="field__sublabel" aria-hidden="true">{label}</span>
      <input
        className="field__input"
        aria-label={name}
        inputMode={decimal ? 'decimal' : 'numeric'}
        placeholder="미입력"
        value={editing ? value : formatInputNumber(value, decimal ? 2 : 0)}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(event) => {
          const next = event.target.value.replace(decimal ? /[^\d.]/g : /\D/g, '');
          if (decimal && !/^\d*(\.\d*)?$/.test(next)) return;
          onChange(next === '.' ? '0.' : next);
        }}
      />
    </label>
  );
}
