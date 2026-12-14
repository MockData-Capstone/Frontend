let sdk: Promise<void> | null = null;

// SDK 스크립트는 한 번만 붙인다. autoload=false로 받은 뒤 kakao.maps.load로 초기화를 끝낸다.
export function loadKakaoMaps(appKey: string): Promise<void> {
  if (!sdk) {
    sdk = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      // 실패하면 다음 마운트에서 다시 시도할 수 있게 비운다.
      const fail = (message: string) => {
        sdk = null;
        script.remove();
        reject(new Error(message));
      };
      // libraries=services: 첫 화면의 장소 검색(kakao.maps.services.Places)
      script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(appKey)}&autoload=false&libraries=services`;
      script.async = true;
      script.onload = () => {
        if (window.kakao?.maps) window.kakao.maps.load(() => resolve());
        else fail('카카오맵 SDK 초기화 실패');
      };
      script.onerror = () => fail('카카오맵 SDK 로드 실패');
      document.head.appendChild(script);
    });
  }
  return sdk;
}

export interface PlaceResult {
  id: string;
  name: string;
  // "주소", "지역", "지하철역", "학교" 또는 카카오 카테고리 이름 (없으면 빈 문자열)
  category: string;
  // 도로명 주소가 없으면 지번 주소. 지역은 시·구·동 전체 이름
  address: string;
  latitude: number;
  longitude: number;
}

// 첫 화면 검색창은 "지역, 지하철역, 학교 검색"이라 이 카테고리를 먼저 보여준다.
const PREFERRED_CATEGORIES: Record<string, string> = { SW8: '지하철역', SC4: '학교' };

function keywordSearch(keyword: string): Promise<kakao.maps.services.PlacesSearchResultItem[]> {
  return new Promise((resolve, reject) => {
    new kakao.maps.services.Places().keywordSearch(
      keyword,
      (result, status) => {
        if (status === 'ZERO_RESULT') resolve([]);
        else if (status !== 'OK') reject(new Error('장소 검색 실패'));
        else resolve(result);
      },
      { size: 15 },
    );
  });
}

// 주소 검색. "신당동"처럼 지역(행정구역) 이름만 맞은 결과와 "명덕로 104"처럼 상세 주소가 맞은 결과가 섞여 온다.
function addressSearch(keyword: string): Promise<kakao.maps.services.AddressSearchResultItem[]> {
  return new Promise((resolve, reject) => {
    new kakao.maps.services.Geocoder().addressSearch(keyword, (result, status) => {
      if (status === 'ZERO_RESULT') resolve([]);
      else if (status !== 'OK') reject(new Error('주소 검색 실패'));
      else resolve(result);
    });
  });
}

// 주소 검색 결과를 상세 주소(category "주소")와 지역(category "지역")으로 나눈다.
// 상세 주소는 그 집의 경사·차량 진입을 볼 수 있고(LOC-03 주소 검색), 지역은 동 전체라 지도만 옮긴다.
export function toAddressResults(items: kakao.maps.services.AddressSearchResultItem[]): {
  addresses: PlaceResult[];
  regions: PlaceResult[];
} {
  const addresses = items
    .filter((item) => item.address_type === 'REGION_ADDR' || item.address_type === 'ROAD_ADDR')
    .map((item) => ({
      id: `address:${item.address_name}`,
      name: item.road_address?.building_name || item.road_address?.address_name || item.address_name,
      category: '주소',
      address: item.road_address?.address_name || item.address_name,
      latitude: Number(item.y),
      longitude: Number(item.x),
    }));
  const regions = items
    .filter((item) => item.address_type === 'REGION')
    .map((item) => ({
      id: `region:${item.address_name}`,
      name: item.address_name.split(' ').at(-1) ?? item.address_name,
      category: '지역',
      address: item.address_name,
      latitude: Number(item.y),
      longitude: Number(item.x),
    }));
  return { addresses, regions };
}

// 상세 주소와 지역, 지하철역·학교를 먼저 보여주고 같은 검색어로 찾은 일반 장소도 이어서 보여준다.
// 클라이언트에서 카카오맵 JS SDK를 직접 부르는 건 허용된 범위다(docs/백엔드와_나눈_역할.md "카카오맵 JS SDK").
export async function searchPlaces(appKey: string, keyword: string, size = 10): Promise<PlaceResult[]> {
  await loadKakaoMaps(appKey);
  const [addressResult, placesResult] = await Promise.allSettled([addressSearch(keyword), keywordSearch(keyword)]);
  const { addresses, regions } = toAddressResults(addressResult.status === 'fulfilled' ? addressResult.value : []);
  const places = placesResult.status === 'fulfilled' ? placesResult.value : [];
  if (placesResult.status === 'rejected' && addresses.length === 0 && regions.length === 0) throw placesResult.reason;

  const preferred = places.filter((item) => item.category_group_code in PREFERRED_CATEGORIES);
  const shownPlaces = [...preferred, ...places.filter((item) => !(item.category_group_code in PREFERRED_CATEGORIES))];
  return [
    ...addresses,
    ...regions,
    ...shownPlaces.map((item) => ({
      id: item.id,
      name: item.place_name,
      category: PREFERRED_CATEGORIES[item.category_group_code] ?? item.category_group_name,
      address: item.road_address_name || item.address_name,
      latitude: Number(item.y),
      longitude: Number(item.x),
    })),
  ].slice(0, size);
}

// 좌표가 속한 법정동 이름 (예: "신당동"). 못 찾으면 null. 추천 위치 후보지 이름이 법정동이라 집을 묶을 때 쓴다.
export async function legalDongOf(appKey: string, latitude: number, longitude: number): Promise<string | null> {
  await loadKakaoMaps(appKey);
  return new Promise((resolve) => {
    new kakao.maps.services.Geocoder().coord2RegionCode(longitude, latitude, (result, status) => {
      if (status !== 'OK') return resolve(null);
      resolve(result.find((r) => r.region_type === 'B')?.region_3depth_name || null);
    });
  });
}
