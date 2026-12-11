/**
 * 点烛仪式的程序化声音（极克制、低增益；无外部素材）。
 * 首次「按下」即在此初始化 AudioContext（满足浏览器手势解锁要求）。
 */

let ctx: AudioContext | null = null;
let noiseSrc: AudioBufferSourceNode | null = null;
let noiseGain: GainNode | null = null;
let enabled = true;

export function isSoundEnabled(): boolean {
  return enabled;
}

export function setSoundEnabled(v: boolean): void {
  enabled = v;
  if (!v) stopHolding();
}

function ensureCtx(): AudioContext | null {
  try {
    if (!ctx) {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** 按下开始：低通噪声缓慢渐强，模拟指尖抚过柴薪的摩擦。 */
export function startHolding(): void {
  if (!enabled) return;
  const c = ensureCtx();
  if (!c) return;
  stopHolding();
  const len = c.sampleRate * 4;
  const buffer = c.createBuffer(1, len, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * 0.4;
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 300;
  const gain = c.createGain();
  gain.gain.value = 0.0001;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(c.destination);
  src.start();
  noiseSrc = src;
  noiseGain = gain;
  gain.gain.linearRampToValueAtTime(0.05, c.currentTime + 0.5);
}

/** 按住进度 0-1 驱动音量渐强。 */
export function holdProgress(p: number): void {
  if (!enabled || !ctx || !noiseGain) return;
  noiseGain.gain.linearRampToValueAtTime(0.02 + p * 0.07, ctx.currentTime + 0.08);
}

/** 点燃：一声暖的低鸣 + 一线高音火星。 */
export function ignite(): void {
  const c = ensureCtx();
  if (!c) return;
  if (!enabled) return;
  stopHolding();

  const o = c.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(230, c.currentTime);
  o.frequency.exponentialRampToValueAtTime(85, c.currentTime + 0.3);
  const og = c.createGain();
  og.gain.setValueAtTime(0.0001, c.currentTime);
  og.gain.exponentialRampToValueAtTime(0.12, c.currentTime + 0.03);
  og.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.6);
  o.connect(og).connect(c.destination);
  o.start();
  o.stop(c.currentTime + 0.7);

  const s = c.createOscillator();
  s.type = 'sine';
  s.frequency.value = 920;
  const sg = c.createGain();
  sg.gain.setValueAtTime(0.0001, c.currentTime);
  sg.gain.exponentialRampToValueAtTime(0.025, c.currentTime + 0.04);
  sg.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.7);
  s.connect(sg).connect(c.destination);
  s.start();
  s.stop(c.currentTime + 0.8);
}

/** 停止按住（松手 / 静音）。 */
export function stopHolding(): void {
  if (!ctx) return;
  if (noiseGain) {
    try {
      noiseGain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.15);
    } catch {
      /* ignore */
    }
  }
  if (noiseSrc) {
    try {
      noiseSrc.stop(ctx.currentTime + 0.2);
    } catch {
      /* ignore */
    }
    noiseSrc.disconnect();
  }
  noiseSrc = null;
  noiseGain = null;
}
