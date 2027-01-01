// 0 KB Procedural Dynamic Tokusatsu BGM Synthesizer (Web Audio API)
// Original Heisei Ultraman-inspired heroic battle score with state-adaptive arrangements,
// automatic voiceover ducking, Safari-safe envelopes, and low CPU overhead for iPad/mobile.

const BGM_STORAGE_KEY = 'ultraman-dyna-bgm-enabled';

const LOOKAHEAD_MS = 35;
const SCHEDULE_AHEAD_SEC = 0.13;

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// MIDI note constants for readable score tables
const N = {
  E2: 40, F2: 41, Fs2: 42, G2: 43, A2: 45, B2: 47,
  C3: 48, Cs3: 49, D3: 50, E3: 52, F3: 53, Fs3: 54, G3: 55, A3: 57, B3: 59,
  C4: 60, Cs4: 61, D4: 62, E4: 64, F4: 65, Fs4: 66, G4: 67, A4: 69, B4: 71,
  C5: 72, Cs5: 73, D5: 74, E5: 76, F5: 77, Fs5: 78, G5: 79, A5: 81, B5: 83,
  C6: 84, Cs6: 85, D6: 86, E6: 88,
};

// Expand compact [stepIndex, midi, durSteps] events into a step-indexed lookup map
function buildNoteTrack(totalSteps, events) {
  const map = new Array(totalSteps).fill(null);
  for (const [step, midi, dur = 2, accent = false] of events) {
    if (step >= 0 && step < totalSteps) {
      map[step] = { midi, dur, accent };
    }
  }
  return map;
}

// Build a driving 8th-note tokusatsu octave bassline from per-bar root notes
function buildOctaveBass(barRoots, doubleTime = false) {
  const totalSteps = barRoots.length * 16;
  const map = new Array(totalSteps).fill(null);
  barRoots.forEach((root, bar) => {
    const base = bar * 16;
    if (doubleTime) {
      // Galloping 16th/8th energy for Climax mode
      const pattern = [
        [0, 0, 2], [2, 12, 1], [3, 0, 1],
        [4, 0, 2], [6, 12, 2],
        [8, 0, 2], [10, 12, 1], [11, 0, 1],
        [12, 0, 2], [14, 12, 2],
      ];
      for (const [off, semi, dur] of pattern) {
        map[base + off] = { midi: root + semi, dur };
      }
    } else {
      // Classic tokusatsu heroic 8th-note octave bounce
      for (let i = 0; i < 8; i++) {
        const off = i * 2;
        const semi = i % 2 === 1 ? 12 : 0;
        map[base + off] = { midi: root + semi, dur: 2 };
      }
    }
  });
  return map;
}

// Build sparkling chord arpeggios from per-bar triads
function buildChordArp(barChords, stride = 2) {
  const totalSteps = barChords.length * 16;
  const map = new Array(totalSteps).fill(null);
  barChords.forEach((chord, bar) => {
    const base = bar * 16;
    const seq = [chord[0], chord[1], chord[2], chord[1], chord[2], chord[1], chord[0], chord[2]];
    for (let i = 0; i < 16; i += stride) {
      const idx = Math.floor(i / stride) % seq.length;
      map[base + i] = { midi: seq[idx], dur: stride };
    }
  });
  return map;
}

// --- 4 Dynamic Tokusatsu Musical Arrangements ---
const SCORES = {
  // 1. Transform / Kaiju Intro: Heroic rising anticipation pulse (4 bars = 64 steps, 134 BPM)
  intro: {
    bpm: 134,
    volume: 0.24,
    steps: 64,
    maxLoops: Infinity,
    bright: false,
    harmonySemi: 0,
    drums: 'march',
    lead: buildNoteTrack(64, [
      [0, N.A4, 4], [6, N.C5, 2], [8, N.E5, 6, true],
      [16, N.F5, 4], [22, N.E5, 2], [24, N.C5, 6],
      [32, N.D5, 4], [38, N.E5, 2], [40, N.G5, 6, true],
      [48, N.E5, 4], [52, N.G5, 4], [56, N.A5, 6, true],
    ]),
    bass: buildOctaveBass([N.A2, N.F2, N.G2, N.E2], false),
    arp: buildChordArp([
      [N.A4, N.C5, N.E5],
      [N.F4, N.A4, N.C5],
      [N.G4, N.B4, N.D5],
      [N.E4, N.B4, N.E5],
    ], 2),
  },

  // 1B. Hero Entrance Fanfare: Soaring brass tokusatsu arrival theme right after transformation!
  // Progression: F - G - Am/F - G/C (4 bars = 64 steps, 138 BPM)
  hero_entrance: {
    bpm: 138,
    volume: 0.30,
    steps: 64,
    maxLoops: Infinity,
    bright: true,
    harmonySemi: -5,
    drums: 'rock',
    lead: buildNoteTrack(64, [
      // Bar 1 (F): heroic brass rising triad!
      [0, N.C5, 2], [2, N.F5, 2], [4, N.A5, 4, true], [8, N.G5, 2], [10, N.F5, 2], [12, N.A5, 4, true],
      // Bar 2 (G): soaring summit!
      [16, N.G5, 2], [18, N.B5, 2], [20, N.D6, 4, true], [24, N.C6, 2], [26, N.B5, 2], [28, N.G5, 4],
      // Bar 3 (Am -> F): proud heroic stance
      [32, N.A5, 4, true], [36, N.G5, 2], [38, N.E5, 2], [40, N.F5, 4, true], [44, N.A5, 4, true],
      // Bar 4 (G -> C): glorious arrival climax!
      [48, N.G5, 2], [50, N.B5, 2], [52, N.C6, 8, true], [60, N.G5, 4],
    ]),
    bass: buildOctaveBass([N.F2, N.G2, N.A2, N.C3], false),
    arp: buildChordArp([
      [N.F4, N.A4, N.C5],
      [N.G4, N.B4, N.D5],
      [N.A4, N.C5, N.E5],
      [N.C5, N.E5, N.G5],
    ], 2),
  },

  // 2. Normal Battle: Bright 8-bar Heisei Ultraman heroic theme in C major / A minor (128 steps, 142 BPM)
  // Progression: F - G - Em - Am | F - G - C - G
  battle: {
    bpm: 142,
    volume: 0.28,
    steps: 128,
    maxLoops: Infinity,
    bright: false,
    harmonySemi: 0,
    drums: 'rock',
    lead: buildNoteTrack(128, [
      // Bar 1 (F)
      [0, N.C5, 3, true], [3, N.C5, 1], [4, N.D5, 2], [6, N.E5, 2], [8, N.F5, 4, true], [12, N.C5, 4],
      // Bar 2 (G)
      [16, N.D5, 3, true], [19, N.D5, 1], [20, N.E5, 2], [22, N.F5, 2], [24, N.G5, 4, true], [28, N.D5, 4],
      // Bar 3 (Em)
      [32, N.E5, 3, true], [35, N.E5, 1], [36, N.G5, 2], [38, N.A5, 2], [40, N.B5, 4, true], [44, N.G5, 4],
      // Bar 4 (Am)
      [48, N.A5, 4, true], [52, N.G5, 2], [54, N.E5, 2], [56, N.C5, 4], [60, N.E5, 4],
      // Bar 5 (F)
      [64, N.F5, 3, true], [67, N.E5, 1], [68, N.D5, 2], [70, N.C5, 2], [72, N.A4, 4], [76, N.C5, 4],
      // Bar 6 (G)
      [80, N.G5, 3, true], [83, N.F5, 1], [84, N.E5, 2], [86, N.D5, 2], [88, N.B4, 4], [92, N.D5, 4],
      // Bar 7 (C)
      [96, N.E5, 2], [98, N.G5, 2], [100, N.C6, 4, true], [104, N.G5, 2], [106, N.E5, 2], [108, N.G5, 4],
      // Bar 8 (G turnaround)
      [112, N.G5, 2], [114, N.A5, 2], [116, N.B5, 4, true], [120, N.G5, 4], [124, N.D5, 4],
    ]),
    bass: buildOctaveBass([N.F2, N.G2, N.E2, N.A2, N.F2, N.G2, N.C3, N.G2], false),
    arp: buildChordArp([
      [N.F4, N.A4, N.C5],
      [N.G4, N.B4, N.D5],
      [N.E4, N.G4, N.B4],
      [N.A4, N.C5, N.E5],
      [N.F4, N.A4, N.C5],
      [N.G4, N.B4, N.D5],
      [N.C5, N.E5, N.G5],
      [N.G4, N.B4, N.D5],
    ], 4),
  },

  // 3. Climax (5-Star Beam Clash / Enraged Kaiju): Modulated +2 semitones to D major!
  // Faster tempo (154 BPM), galloping bass, power-fifth brass harmony & driving 16th hi-hats!
  // Progression: G - A - Bm - A | G - A - D - A
  climax: {
    bpm: 154,
    volume: 0.31,
    steps: 128,
    maxLoops: Infinity,
    bright: true,
    harmonySemi: -5, // Adds resonant brass fourth below (inverted 5th power chord!)
    drums: 'climax',
    lead: buildNoteTrack(128, [
      // Bar 1 (G)
      [0, N.D5, 2], [2, N.G5, 2], [4, N.B5, 4, true], [8, N.A5, 2], [10, N.G5, 2], [12, N.D5, 4],
      // Bar 2 (A)
      [16, N.E5, 2], [18, N.A5, 2], [20, N.Cs6, 4, true], [24, N.B5, 2], [26, N.A5, 2], [28, N.E5, 4],
      // Bar 3 (Bm)
      [32, N.Fs5, 2], [34, N.B5, 2], [36, N.D6, 4, true], [40, N.Cs6, 2], [42, N.B5, 2], [44, N.Fs5, 4],
      // Bar 4 (A crescendo)
      [48, N.A5, 2], [50, N.B5, 2], [52, N.Cs6, 4, true], [56, N.D6, 4, true], [60, N.E6, 4, true],
      // Bar 5 (G)
      [64, N.D6, 3, true], [67, N.B5, 1], [68, N.G5, 2], [70, N.A5, 2], [72, N.B5, 4, true], [76, N.G5, 4],
      // Bar 6 (A)
      [80, N.E6, 3, true], [83, N.Cs6, 1], [84, N.A5, 2], [86, N.B5, 2], [88, N.Cs6, 4, true], [92, N.A5, 4],
      // Bar 7 (D)
      [96, N.D6, 4, true], [100, N.A5, 2], [102, N.Fs5, 2], [104, N.A5, 4], [108, N.D6, 4, true],
      // Bar 8 (A turnaround)
      [112, N.Cs6, 2], [114, N.B5, 2], [116, N.A5, 4, true], [120, N.E5, 2], [122, N.Fs5, 2], [124, N.A5, 4],
    ]),
    bass: buildOctaveBass([N.G2, N.A2, N.B2, N.A2, N.G2, N.A2, N.D3, N.A2], true),
    arp: buildChordArp([
      [N.G4, N.B4, N.D5],
      [N.A4, N.Cs5, N.E5],
      [N.B4, N.D5, N.Fs5],
      [N.A4, N.Cs5, N.E5],
      [N.G4, N.B4, N.D5],
      [N.A4, N.Cs5, N.E5],
      [N.D5, N.Fs5, N.A5],
      [N.A4, N.Cs5, N.E5],
    ], 2),
  },

  // 4. Victory Celebration: Warm, bright 4-bar heroic cadence (plays 2 loops then gently fades out!)
  // Progression: C - G - F - C
  victory: {
    bpm: 132,
    volume: 0.22,
    steps: 64,
    maxLoops: 2,
    bright: false,
    harmonySemi: 0,
    drums: 'light',
    lead: buildNoteTrack(64, [
      // Bar 1 (C)
      [0, N.C5, 2], [2, N.E5, 2], [4, N.G5, 4, true], [8, N.C6, 4, true], [12, N.G5, 4],
      // Bar 2 (G)
      [16, N.B5, 4, true], [20, N.A5, 2], [22, N.G5, 2], [24, N.D5, 4], [28, N.G5, 4],
      // Bar 3 (F)
      [32, N.A5, 4, true], [36, N.G5, 2], [38, N.F5, 2], [40, N.E5, 4], [44, N.D5, 4],
      // Bar 4 (C resolve)
      [48, N.E5, 2], [50, N.G5, 2], [52, N.C6, 8, true], [60, N.G5, 4],
    ]),
    bass: buildOctaveBass([N.C3, N.G2, N.F2, N.C3], false),
    arp: buildChordArp([
      [N.C5, N.E5, N.G5],
      [N.G4, N.B4, N.D5],
      [N.F4, N.A4, N.C5],
      [N.C5, N.E5, N.G5],
    ], 2),
  },
};

export const BGM_SCORES = SCORES;

export class TokusatsuBGM {
  constructor() {
    this.ctx = null;
    this.busGain = null;
    this.duckGain = null;
    this.muteGain = null;
    this.masterFilter = null;
    this.noiseBuffer = null;

    this.enabled = this._loadEnabledPref();
    this.muted = false;
    this.ducked = false;
    this.suspended = false;

    this.mode = 'off'; // 'off' | 'intro' | 'battle' | 'climax' | 'victory'
    this.stepIndex = 0;
    this.loopCount = 0;
    this._finishedCurrentMode = false;
    this.nextNoteTime = 0;
    this._timer = null;
    this._scheduledCount = 0;
  }

  _loadEnabledPref() {
    try {
      const saved = window.localStorage.getItem(BGM_STORAGE_KEY);
      if (saved === '0' || saved === 'false') return false;
    } catch {
      // Storage may be restricted in private browsing
    }
    return true;
  }

  _saveEnabledPref() {
    try {
      window.localStorage.setItem(BGM_STORAGE_KEY, this.enabled ? '1' : '0');
    } catch {
      // Ignore storage failures
    }
  }

  attachContext(ctx) {
    if (!ctx) return;
    if (this.ctx === ctx && this.busGain) {
      this._syncScheduler();
      return;
    }
    this.ctx = ctx;

    // Signal chain: Voices -> busGain (mode volume) -> masterFilter (warmth) -> duckGain (voice duck) -> muteGain -> destination
    this.busGain = ctx.createGain();
    this.busGain.gain.value = 0.22;

    this.masterFilter = ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = 7600;
    this.masterFilter.Q.value = 0.6;

    this.duckGain = ctx.createGain();
    this.duckGain.gain.value = this.ducked ? 0.3 : 1.0;

    this.muteGain = ctx.createGain();
    this.muteGain.gain.value = this._shouldBeAudible() ? 1.0 : 0.0001;

    this.busGain.connect(this.masterFilter);
    this.masterFilter.connect(this.duckGain);
    this.duckGain.connect(this.muteGain);
    this.muteGain.connect(ctx.destination);

    // Pre-allocate ONE short white-noise buffer for all snare/hi-hat hits (zero GC allocation during battle!)
    const noiseLen = Math.floor(ctx.sampleRate * 0.2);
    const buffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;

    this._syncScheduler();
  }

  _shouldBeAudible() {
    return this.enabled && !this.muted && !this.suspended && this.mode !== 'off' && !this._finishedCurrentMode;
  }

  setMode(nextMode) {
    const valid = nextMode === 'off' || Boolean(SCORES[nextMode]);
    const target = valid ? nextMode : 'off';
    if (this.mode === target) {
      this._syncScheduler();
      return;
    }

    const prevMode = this.mode;
    this.mode = target;
    this.loopCount = 0;
    this._finishedCurrentMode = false;

    if (target === 'off') {
      this._stopScheduler();
      this._rampMute(0.0001, 0.14);
      return;
    }

    const score = SCORES[target];
    // Preserve beat phase cleanly when shifting between battle <-> climax so transition feels seamless!
    if ((prevMode === 'battle' && target === 'climax') || (prevMode === 'climax' && target === 'battle')) {
      this.stepIndex = this.stepIndex % score.steps;
    } else {
      this.stepIndex = 0;
    }

    this._setBusVolume(score.volume, 0.18);
    this._syncScheduler();
  }

  toggleEnabled() {
    this.enabled = !this.enabled;
    this._saveEnabledPref();
    this._syncScheduler();
    return this.enabled;
  }

  setEnabled(flag) {
    const next = Boolean(flag);
    if (this.enabled === next) return;
    this.enabled = next;
    this._saveEnabledPref();
    this._syncScheduler();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._syncScheduler();
  }

  // Called by VoiceManager whenever Chinese voiceover starts/stops so kids always hear instructions clearly
  setDucked(isDucked) {
    const next = Boolean(isDucked);
    if (this.ducked === next) return;
    this.ducked = next;
    if (!this.ctx || !this.duckGain) return;
    const now = this.ctx.currentTime;
    const target = next ? 0.3 : 1.0;
    const tc = next ? 0.045 : 0.16;
    try {
      this.duckGain.gain.cancelScheduledValues(now);
      this.duckGain.gain.setTargetAtTime(target, now, tc);
    } catch {
      this.duckGain.gain.value = target;
    }
  }

  suspend() {
    this.suspended = true;
    this._stopScheduler();
    this._rampMute(0.0001, 0.05);
  }

  resumeIfNeeded() {
    this.suspended = false;
    this._syncScheduler();
  }

  getState() {
    const score = SCORES[this.mode] || null;
    return {
      mode: this.mode,
      enabled: this.enabled,
      muted: this.muted,
      ducked: this.ducked,
      suspended: this.suspended,
      playing: Boolean(this._timer),
      bpm: score ? score.bpm : 0,
      stepIndex: this.stepIndex,
      scheduledNotes: this._scheduledCount,
      duckGainTarget: this.ducked ? 0.3 : 1.0,
    };
  }

  _setBusVolume(targetVol, rampSec = 0.15) {
    if (!this.ctx || !this.busGain) return;
    const now = this.ctx.currentTime;
    const safeVol = Math.max(0.0001, targetVol);
    try {
      this.busGain.gain.cancelScheduledValues(now);
      this.busGain.gain.setTargetAtTime(safeVol, now, Math.max(0.02, rampSec * 0.4));
    } catch {
      this.busGain.gain.value = safeVol;
    }
  }

  _rampMute(targetVal, rampSec = 0.08) {
    if (!this.ctx || !this.muteGain) return;
    const now = this.ctx.currentTime;
    const safeVal = Math.max(0.0001, targetVal);
    try {
      this.muteGain.gain.cancelScheduledValues(now);
      this.muteGain.gain.setTargetAtTime(safeVal, now, Math.max(0.015, rampSec * 0.35));
    } catch {
      this.muteGain.gain.value = safeVal;
    }
  }

  _stopScheduler() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  _syncScheduler() {
    if (!this._shouldBeAudible()) {
      this._stopScheduler();
      this._rampMute(0.0001, 0.06);
      return;
    }

    if (!this.ctx || !this.busGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const score = SCORES[this.mode];
    if (!score) return;

    this._setBusVolume(score.volume, 0.16);
    this._rampMute(1.0, 0.08);

    if (!this._timer) {
      this.nextNoteTime = this.ctx.currentTime + 0.04;
      this._timer = setInterval(() => this._tick(), LOOKAHEAD_MS);
      this._tick();
    }
  }

  _tick() {
    if (!this._shouldBeAudible() || !this.ctx || this.ctx.state !== 'running') return;
    const score = SCORES[this.mode];
    if (!score) {
      this._stopScheduler();
      return;
    }

    const stepDur = 60 / score.bpm / 4; // 16th note duration in seconds
    const now = this.ctx.currentTime;

    // If audio clock jumped forward (e.g., temporary throttle), snap cleanly without note burst
    if (this.nextNoteTime < now - 0.25) {
      this.nextNoteTime = now + 0.02;
    }

    let scheduledThisTick = 0;
    while (this.nextNoteTime < now + SCHEDULE_AHEAD_SEC && scheduledThisTick < 4) {
      this._scheduleStep(score, this.stepIndex, this.nextNoteTime, stepDur);
      this.nextNoteTime += stepDur;
      this.stepIndex += 1;
      scheduledThisTick += 1;

      if (this.stepIndex >= score.steps) {
        this.stepIndex = 0;
        this.loopCount += 1;
        if (this.loopCount >= score.maxLoops) {
          // Victory outro completed its celebration loops -> fade softly to silence!
          this._finishedCurrentMode = true;
          this._stopScheduler();
          this._rampMute(0.0001, 0.45);
          break;
        }
      }
    }
  }

  _scheduleStep(score, step, time, stepDur) {
    // 1. Heroic Brass-Synth Lead
    const leadEv = score.lead[step];
    if (leadEv) {
      const durSec = Math.max(0.06, leadEv.dur * stepDur * 0.92);
      const vol = leadEv.accent ? 0.34 : 0.28;
      this._playBrassLead(time, leadEv.midi, durSec, vol, score.bright);
      if (score.harmonySemi && leadEv.accent) {
        this._playBrassLead(time, leadEv.midi + score.harmonySemi, durSec * 0.88, 0.14, false);
      }
      this._scheduledCount += 1;
    }

    // 2. Driving Tokusatsu Synth Bass
    const bassEv = score.bass[step];
    if (bassEv) {
      const durSec = Math.max(0.06, bassEv.dur * stepDur * 0.84);
      this._playBass(time, bassEv.midi, durSec, score.bright ? 0.38 : 0.34);
      this._scheduledCount += 1;
    }

    // 3. Shimmering Chord Arpeggio
    const arpEv = score.arp[step];
    if (arpEv) {
      const durSec = Math.max(0.05, arpEv.dur * stepDur * 0.72);
      this._playArp(time, arpEv.midi, durSec, score.bright ? 0.13 : 0.1);
    }

    // 4. Crisp Arcade Rock Percussion
    const beatStep = step % 16;
    const isTurnaroundBar = step % 64 >= 48;

    if (score.drums === 'march') {
      if (beatStep === 0 || beatStep === 8) this._playKick(time, 0.46);
      if (beatStep === 4 || beatStep === 12 || (isTurnaroundBar && beatStep >= 12 && beatStep % 2 === 0)) {
        this._playSnare(time, 0.22);
      }
      if (beatStep % 2 === 0) this._playHat(time, 0.08, false);
    } else if (score.drums === 'rock') {
      if (beatStep === 0 || beatStep === 6 || beatStep === 8 || beatStep === 10) {
        this._playKick(time, beatStep === 0 || beatStep === 8 ? 0.56 : 0.4);
      }
      if (beatStep === 4 || beatStep === 12) {
        this._playSnare(time, 0.34);
      }
      if (beatStep % 2 === 0) {
        this._playHat(time, beatStep % 4 === 2 ? 0.13 : 0.08, beatStep === 14);
      }
      // Bar 4 & Bar 8 heroic tom fill
      if (isTurnaroundBar && (beatStep === 13 || beatStep === 14 || beatStep === 15)) {
        const tomMidi = beatStep === 13 ? 52 : beatStep === 14 ? 48 : 45;
        this._playTom(time, tomMidi, 0.3);
      }
    } else if (score.drums === 'climax') {
      // High-octane double-time tokusatsu climax groove
      if (beatStep === 0 || beatStep === 3 || beatStep === 6 || beatStep === 8 || beatStep === 10 || beatStep === 14) {
        this._playKick(time, beatStep === 0 || beatStep === 8 ? 0.62 : 0.42);
      }
      if (beatStep === 4 || beatStep === 12) {
        this._playSnare(time, 0.4);
      }
      // Driving 16th-note hi-hats
      this._playHat(time, beatStep % 2 === 0 ? 0.12 : 0.06, beatStep === 14);
      if (isTurnaroundBar && beatStep >= 12) {
        const tomMidi = 55 - (beatStep - 12) * 3;
        this._playTom(time, tomMidi, 0.34);
      }
    } else if (score.drums === 'light') {
      if (beatStep === 0 || beatStep === 8) this._playKick(time, 0.36);
      if (beatStep === 4 || beatStep === 12) this._playSnare(time, 0.18);
      if (beatStep % 4 === 2) this._playHat(time, 0.07, false);
    }
  }

  // --- Lightweight Synth Voices (100% Safari-safe, zero allocations) ---

  _playBrassLead(time, midi, durSec, volume, bright = false) {
    const freq = midiToFreq(midi);
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, time);
    osc1.detune.setValueAtTime(-5, time);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq, time);
    osc2.detune.setValueAtTime(6, time);

    // Classic synth-brass filter sweep gives warm heroic horn attack
    filter.type = 'lowpass';
    const peakCutoff = bright ? 3400 : 2500;
    const sustainCutoff = bright ? 1750 : 1250;
    filter.frequency.setValueAtTime(480, time);
    filter.frequency.linearRampToValueAtTime(peakCutoff, time + Math.min(0.035, durSec * 0.35));
    filter.frequency.exponentialRampToValueAtTime(sustainCutoff, time + durSec);
    filter.Q.value = bright ? 2.1 : 1.4;

    const attack = Math.min(0.018, durSec * 0.2);
    const release = Math.min(0.055, durSec * 0.3);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(volume, time + attack);
    gain.gain.setValueAtTime(volume * 0.85, time + Math.max(attack, durSec - release));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + durSec + 0.02);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.busGain);

    osc1.start(time);
    osc2.start(time);
    const stopAt = time + durSec + 0.03;
    osc1.stop(stopAt);
    osc2.stop(stopAt);
  }

  _playBass(time, midi, durSec, volume) {
    const freq = midiToFreq(midi);
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, time);
    filter.frequency.exponentialRampToValueAtTime(190, time + durSec);
    filter.Q.value = 1.6;

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + durSec + 0.015);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.busGain);

    osc.start(time);
    osc.stop(time + durSec + 0.025);
  }

  _playArp(time, midi, durSec, volume) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(midiToFreq(midi), time);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + durSec + 0.01);

    osc.connect(gain);
    gain.connect(this.busGain);
    osc.start(time);
    osc.stop(time + durSec + 0.02);
  }

  _playKick(time, volume) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(148, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.095);

    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.13);

    osc.connect(gain);
    gain.connect(this.busGain);
    osc.start(time);
    osc.stop(time + 0.14);
  }

  _playSnare(time, volume) {
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 1650;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(volume, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.busGain);
      src.start(time);
      src.stop(time + 0.12);
    }

    // Crisp snare body thump
    const body = this.ctx.createOscillator();
    const bGain = this.ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(195, time);
    body.frequency.exponentialRampToValueAtTime(105, time + 0.055);
    bGain.gain.setValueAtTime(volume * 0.55, time);
    bGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.065);

    body.connect(bGain);
    bGain.connect(this.busGain);
    body.start(time);
    body.stop(time + 0.075);
  }

  _playHat(time, volume, open = false) {
    if (!this.noiseBuffer) return;
    const dur = open ? 0.1 : 0.032;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 7200;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.busGain);
    src.start(time);
    src.stop(time + dur + 0.01);
  }

  _playTom(time, midi, volume) {
    const startFreq = midiToFreq(midi + 5);
    const endFreq = midiToFreq(midi - 4);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), time + 0.12);
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);

    osc.connect(gain);
    gain.connect(this.busGain);
    osc.start(time);
    osc.stop(time + 0.15);
  }
}
