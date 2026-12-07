// D7 목소리 섞어 녹화 (집보기 설계 8.4절, 12-06 결정).
// 호스트 기기에서 호스트 마이크와 다른 참여자 목소리(원격 소리 트랙)를 AudioContext로 섞어 소리 트랙 1개로 만든다.
// 참여자가 들어오고 나가면 섞는 입력만 붙이고 떼므로, 녹화기에 넣은 소리 트랙은 그대로다.
// 섞기를 만들지 못하거나 멈춰 있는 기기(브라우저가 소리 재생을 막음)는 호스트 마이크만 녹화한다.

const isLiveAudio = (track: MediaStreamTrack | null | undefined): track is MediaStreamTrack =>
  Boolean(track && track.kind === 'audio' && track.readyState === 'live');

export class VoiceMix {
  // 섞은 소리. 녹화기에 넣는다
  readonly track: MediaStreamTrack;
  private readonly ctx: AudioContext;
  private readonly output: MediaStreamAudioDestinationNode;
  // 붙인 입력. 트랙 id로 찾는다
  private readonly inputs = new Map<string, MediaStreamAudioSourceNode>();

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.output = ctx.createMediaStreamDestination();
    this.track = this.output.stream.getAudioTracks()[0];
  }

  // 소리가 실제로 섞이고 있는지. 멈춰 있으면 섞은 트랙은 조용하다.
  get running(): boolean {
    return this.ctx.state === 'running';
  }

  // 멈춘 섞기를 다시 돌린다. 사용자가 화면을 누른 순간에 부르면 막힌 소리가 풀린다.
  resume() {
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  // 섞을 소리 트랙을 정한다. 목록에 없는 입력은 떼고 새 입력만 붙인다. 끝난 트랙과 영상 트랙은 붙이지 않는다.
  setInputs(tracks: (MediaStreamTrack | null | undefined)[]) {
    const wanted = new Map(tracks.filter(isLiveAudio).map((track) => [track.id, track]));
    for (const [id, node] of this.inputs) {
      if (wanted.has(id)) continue;
      node.disconnect();
      this.inputs.delete(id);
    }
    for (const [id, track] of wanted) {
      if (this.inputs.has(id)) continue;
      const node = this.ctx.createMediaStreamSource(new MediaStream([track]));
      node.connect(this.output);
      this.inputs.set(id, node);
    }
  }

  // 녹화가 끝나면 부른다. 입력을 떼고 AudioContext를 닫는다. 마이크·원격 트랙은 끄지 않는다.
  close() {
    this.inputs.forEach((node) => node.disconnect());
    this.inputs.clear();
    this.track.stop();
    this.ctx.close().catch(() => {});
  }
}

// 섞기를 만들 수 없는 브라우저면 null이다(호스트 마이크만 녹화).
export function createVoiceMix(): VoiceMix | null {
  if (typeof AudioContext === 'undefined') return null;
  try {
    const mix = new VoiceMix(new AudioContext());
    mix.resume();
    return mix;
  } catch {
    return null;
  }
}

// 녹화할 트랙: 카메라 영상과 소리. 섞기가 돌고 있으면 섞은 소리, 아니면 호스트 마이크.
// 녹화기는 구간을 열 때마다 부르므로, 카메라를 바꾸거나 섞기가 풀리면 다음 구간부터 반영된다.
export function recordingTracks(camera: MediaStream, mix: VoiceMix | null): MediaStreamTrack[] {
  const audio = mix?.running ? mix.track : camera.getAudioTracks()[0];
  return audio ? [...camera.getVideoTracks(), audio] : camera.getVideoTracks();
}
