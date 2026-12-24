let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctor =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function unlockTimerAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

function playTone(frequency: number, durationSec: number, gainPeak = 0.18): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  } catch {
    // Ignore audio errors
  }
}

export function playCountdownBeep(): void {
  playTone(880, 0.14, 0.22);
}

export function playStartGoBeep(): void {
  playTone(1320, 0.42, 0.3);
}

export function playTapFeedback(): void {
  playTone(720, 0.07, 0.12);
}

export function playTheftAlertSound(): void {
  playTone(520, 0.14, 0.22);
  window.setTimeout(() => playTone(390, 0.22, 0.22), 140);
}

export function playCelebrationChime(): void {
  playTone(660, 0.12, 0.18);
  window.setTimeout(() => playTone(880, 0.14, 0.2), 120);
  window.setTimeout(() => playTone(1100, 0.26, 0.22), 250);
}
