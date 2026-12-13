import { useEffect, useEffectEvent } from 'react';
import type { RemoteAudio, TourConnection } from '../../lib/webrtc';
import { isParked } from './handover';
import { releaseVoices, syncVoices } from './voiceOutput';

const NO_VOICES: RemoteAudio[] = [];

// 송출·시청 화면이 다른 참여자 목소리를 재생한다(voiceOutput). 소리가 있는 자동 재생이 막히면 onBlocked를 부른다.
// 화면을 떠날 때 연결을 다음 화면에 맡겼으면(호스트 넘기기, TOUR-11) <audio>를 그대로 두어 소리가 끊기지 않는다.
export function useVoiceOutput(
  connection: TourConnection | null,
  voices: RemoteAudio[] | undefined,
  muted: boolean,
  onBlocked: () => void,
) {
  const blocked = useEffectEvent(onBlocked);
  const list = voices ?? NO_VOICES;

  useEffect(() => {
    if (connection) syncVoices(connection, list, muted, () => blocked());
  }, [connection, list, muted]);

  useEffect(() => {
    if (!connection) return;
    return () => {
      if (!isParked(connection)) releaseVoices(connection);
    };
  }, [connection]);
}
