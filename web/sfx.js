// 极简 WebAudio 音效：不加载任何素材，全部现场合成。
export function createSfx() {
  let audio = null;
  let muted = false;

  function context() {
    if (typeof window === 'undefined') return null;
    if (!audio) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      audio = new Ctor();
    }
    if (audio.state === 'suspended') audio.resume();
    return audio;
  }

  function tone({ freq = 440, to = null, dur = 0.1, type = 'sine', gain = 0.05, delay = 0 }) {
    if (muted) return;
    const ac = context();
    if (!ac) return;
    const start = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const amp = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, start + dur);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(amp).connect(ac.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  return {
    isMuted: () => muted,
    setMuted(value) {
      muted = Boolean(value);
      return muted;
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    // 按键/锁定：一声轻点
    tick() {
      tone({ freq: 660, dur: 0.05, type: 'triangle', gain: 0.03 });
    },
    // 出手：短促的“呼”
    release() {
      tone({ freq: 320, to: 120, dur: 0.18, type: 'sine', gain: 0.035 });
    },
    // 进球：上行的两声
    score(swish) {
      tone({ freq: swish ? 880 : 740, to: swish ? 1320 : 990, dur: 0.16, type: 'triangle', gain: 0.06 });
      tone({ freq: swish ? 1320 : 1110, dur: 0.12, type: 'sine', gain: 0.04, delay: 0.1 });
    },
    // 不进：闷响
    miss() {
      tone({ freq: 200, to: 90, dur: 0.22, type: 'square', gain: 0.028 });
    },
  };
}
