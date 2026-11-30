import { createContext, useContext } from 'react';

// 그룹 상단바 [집보기] 오른쪽의 장소 검색 자리. 지도가 있는 화면(함께 찾기)이 이 자리에 검색을 그린다(createPortal).
// 자리가 아직 없거나 그룹 밖이면 null.
export const HeaderSearchSlotContext = createContext<HTMLElement | null>(null);

export function useHeaderSearchSlot() {
  return useContext(HeaderSearchSlotContext);
}
