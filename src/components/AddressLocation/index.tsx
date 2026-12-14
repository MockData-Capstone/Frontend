import { useEffect, useState, type ReactNode } from 'react';
import { getErrorMessage } from '../../lib/authApi';
import { analyzeAddress } from '../../lib/locationApi';
import { formatMeters, formatPercent, gradeLabel, vehicleLabel } from '../../pages/candidates/format';
import type { AddressLocation as AddressLocationData } from '../../types';
import './AddressLocation.css';

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'done'; data: AddressLocationData };

// LOC-03 주소 검색: 검색해서 고른 집 주소의 경사도·차량 진입성.
// 추천 위치는 동 단위라 그 값으로는 집을 고를 수 없어서, 실제 주소로 다시 계산한 값을 보여 준다.
// 주소가 바뀌면 화면에서 key를 바꿔 새로 그린다(이전 결과가 잠깐 남지 않게).
// actions가 있으면 분석이 끝난 뒤 결과 아래에 그린다(그룹 화면의 [후보지로 추가]·[대화에 공유]).
export default function AddressLocation({
  address,
  workspaceId,
  actions,
}: {
  address: string;
  workspaceId?: number;
  actions?: (data: AddressLocationData) => ReactNode;
}) {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    analyzeAddress(address, { workspaceId, signal: controller.signal })
      .then((data) => setState({ status: 'done', data }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', message: getErrorMessage(err, '입지 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.') });
      });
    return () => controller.abort();
  }, [address, workspaceId]);

  if (state.status === 'loading') {
    return (
      <section className="address-location" aria-busy="true" aria-label="이 위치의 경사·차량 진입">
        <p className="address-location__hint">이 위치의 경사와 차량 진입을 분석하는 중이에요. 길게는 1분쯤 걸려요.</p>
      </section>
    );
  }
  if (state.status === 'error') {
    return (
      <section className="address-location" aria-label="이 위치의 경사·차량 진입">
        <p className="address-location__error" role="alert">{state.message}</p>
      </section>
    );
  }

  const { data } = state;
  const { slope, vehicleAccess } = data.location;
  const estimated = Boolean(slope?.estimated || vehicleAccess?.estimated);
  return (
    <section className="address-location" aria-label="이 위치의 경사·차량 진입">
      <p className="address-location__address">
        {data.placeName && <strong>{data.placeName}</strong>}
        <span>{data.roadAddress ?? data.address}</span>
      </p>

      <dl className="address-location__items">
        <div className="address-location__item">
          <dt>차량 진입</dt>
          <dd>
            {vehicleAccess ? (
              <>
                <span className={`address-location__value is-${vehicleAccess.access.toLowerCase()}`}>
                  {vehicleLabel(vehicleAccess.access)}
                </span>
                {vehicleAccess.widthMeters != null && (
                  <span className="address-location__detail">골목 폭 약 {formatMeters(vehicleAccess.widthMeters)}</span>
                )}
                {vehicleAccess.reason && <span className="address-location__detail">{vehicleAccess.reason}</span>}
              </>
            ) : (
              <span className="address-location__detail">정보 없음</span>
            )}
          </dd>
        </div>

        <div className="address-location__item">
          <dt>경사</dt>
          <dd>
            {slope && slope.averagePercent !== null ? (
              <>
                <span className="address-location__value">
                  평균 {formatPercent(slope.averagePercent)}
                  {slope.maxPercent !== null && ` · 최대 ${formatPercent(slope.maxPercent)}`}
                  {slope.grade && ` · ${gradeLabel(slope.grade)}`}
                </span>
                {slope.destination && (
                  <span className="address-location__detail">{slope.destination}까지 걸어가는 길 기준</span>
                )}
              </>
            ) : (
              <span className="address-location__detail">정보 없음</span>
            )}
          </dd>
        </div>
      </dl>

      {estimated && <p className="address-location__note">추정치예요. 현장에서 한 번 더 확인해 주세요.</p>}
      {actions?.(data)}
    </section>
  );
}
