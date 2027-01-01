// Mobile & iOS Safari-proof Voiceover Manager:
// Uses Web Audio API (AudioContext + decodeAudioData) unlocked on the user's first tap,
// guaranteeing 100% reliable voice playback across iPad/iPhone Safari, Android, and Desktop,
// with automatic fallback to HTMLAudio / Chinese Web Speech TTS if needed.

import { fetchAssetArrayBuffer, getCanonicalAssetUrl } from './assetUrls.js';

function resolveAssetUrl(relPath) {
  return getCanonicalAssetUrl(relPath);
}

export const VOICE_CLIPS = {
  transform_prompt: {
    file: 'audio/voice/01_transform_prompt.mp3',
    text: '举起右手，准备变身戴拿奥特曼！',
  },
  transform_done: {
    file: 'audio/voice/02_transform_done.mp3',
    text: '戴拿奥特曼，闪亮登场！',
  },
  kaiju_appear: {
    file: 'audio/voice/03_kaiju_appear.mp3',
    text: '不好！熔岩巨兽出现啦！准备战斗！',
  },
  wave_barrage: {
    file: 'audio/voice/04_wave_barrage.mp3',
    text: '开始攻击！双手交替向前挥动，发射能量光弹！',
  },
  wave_throw: {
    file: 'audio/voice/05_wave_throw.mp3',
    text: '注意！怪兽扔巨石过来了！快挥手打碎它！',
  },
  wave_jump: {
    file: 'audio/voice/06_wave_jump.mp3',
    text: '地震波来啦！双手高举，跳起来躲开！',
  },
  wave_beam: {
    file: 'audio/voice/07_wave_beam.mp3',
    text: '能量满啦！摆出十字手势不要动，发射索尔捷特光线！',
  },
  beam_hit: {
    file: 'audio/voice/08_beam_hit.mp3',
    text: '索尔捷特光线命中！干得漂亮！',
  },
  cheer_great: {
    file: 'audio/voice/09_cheer_great.mp3',
    text: '太棒了！继续加油！',
  },
  kaiju_regen: {
    file: 'audio/voice/10_kaiju_regen.mp3',
    text: '小心！怪兽正在恢复体力，准备下一回合！',
  },
  victory: {
    file: 'audio/voice/11_victory.mp3',
    text: '太厉害了！怪兽被打败啦！你就是光之小勇士！',
  },
  defeat: {
    file: 'audio/voice/12_defeat.mp3',
    text: '别灰心，举起双手再来挑战一次吧！',
  },
  rest_reminder: {
    file: 'audio/voice/13_rest_reminder_v2.mp3',
    text: '小勇士太棒啦！戴拿的能量已经用完，要回光之国充能休息哦。你也休息一下眼睛，喝口水，我们下次再一起守护地球吧！',
    originOnly: true,
  },
};

export class VoiceManager {
  constructor() {
    this.muted = false;
    this.ctx = null;
    this.rawBuffers = new Map(); // clipId -> ArrayBuffer (fetched early, before user gesture!)
    this.decodedBuffers = new Map(); // clipId -> AudioBuffer
    this.decodingPromises = new Map(); // clipId -> Promise<AudioBuffer|null>
    this.currentSource = null;
    this.currentHtmlAudio = null;
    this.zhVoice = null;
    this.lastSpokenId = null;
    this.lastSpokenAt = 0;
    this._prefetchedIds = new Set();
    this.onSpeakingChange = null;
    this._isSpeaking = false;

    this._initTTS();
    // Only prefetch the first 2 opening clips at startup so we don't compete with 3D model & AI pose engine!
    this._prefetchIds(['transform_prompt', 'transform_done']);
  }

  _initTTS() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const pickVoice = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      this.zhVoice =
        voices.find(
          (v) =>
            /zh-CN|zh_CN/i.test(v.lang) &&
            /Ting|Meijia|Sinji|Xiaoxiao|Google|Microsoft/i.test(v.name)
        ) ||
        voices.find((v) => /^zh/i.test(v.lang)) ||
        null;
    };
    pickVoice();
    window.speechSynthesis.onvoiceschanged = pickVoice;
  }

  _prefetchIds(ids) {
    if (typeof fetch === 'undefined') return;
    ids.forEach((id) => {
      if (this._prefetchedIds.has(id) || this.rawBuffers.has(id)) return;
      const cfg = VOICE_CLIPS[id];
      if (!cfg) return;
      this._prefetchedIds.add(id);
      fetchAssetArrayBuffer(cfg.file, { mime: 'audio/mpeg', originOnly: Boolean(cfg.originOnly) })
        .then(({ buffer }) => {
          if (buffer && buffer.byteLength > 0) {
            this.rawBuffers.set(id, buffer);
            if (this.ctx) {
              this._decodeClip(id);
            }
          }
        })
        .catch(() => {
          this._prefetchedIds.delete(id);
        });
    });
  }

  // Called after pose model finishes preloading or once battle begins so voice files never block startup
  prefetchRemaining() {
    this._prefetchIds(Object.keys(VOICE_CLIPS));
  }

  // Must be called synchronously inside a user tap/click handler on iOS Safari!
  unlock(sharedAudioCtx = null) {
    if (sharedAudioCtx) {
      this.ctx = sharedAudioCtx;
    } else if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }

    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      // Play a 1-sample silent buffer synchronously to fully unlock iOS Safari audio output
      try {
        const silent = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.ctx.destination);
        src.start(0);
      } catch {
        // ignore
      }
      // Kick off decoding for any already-fetched MP3 buffers
      for (const id of this.rawBuffers.keys()) {
        this._decodeClip(id);
      }
    }
  }

  async _decodeClip(clipId) {
    if (this.decodedBuffers.has(clipId)) {
      return this.decodedBuffers.get(clipId);
    }
    if (this.decodingPromises.has(clipId)) {
      return this.decodingPromises.get(clipId);
    }
    if (!this.ctx) return null;

    const task = (async () => {
      try {
        let raw = this.rawBuffers.get(clipId);
        if (!raw) {
          const cfg = VOICE_CLIPS[clipId];
          if (!cfg) return null;
          const { buffer } = await fetchAssetArrayBuffer(cfg.file, {
            mime: 'audio/mpeg',
            originOnly: Boolean(cfg.originOnly),
          });
          raw = buffer;
          this.rawBuffers.set(clipId, raw);
        }
        // Slice copy because decodeAudioData detaches the passed ArrayBuffer in Safari
        const audioBuffer = await this.ctx.decodeAudioData(raw.slice(0));
        this.decodedBuffers.set(clipId, audioBuffer);
        return audioBuffer;
      } catch {
        return null;
      } finally {
        this.decodingPromises.delete(clipId);
      }
    })();

    this.decodingPromises.set(clipId, task);
    return task;
  }

  _setSpeaking(speaking) {
    const next = Boolean(speaking);
    if (this._isSpeaking === next) return;
    this._isSpeaking = next;
    try {
      this.onSpeakingChange?.(next);
    } catch {
      // Ignore callback errors
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (muted) this.stop();
  }

  stop() {
    if (this.currentSource) {
      try {
        this.currentSource.onended = null;
        this.currentSource.stop(0);
        this.currentSource.disconnect();
      } catch {
        // ignore already stopped
      }
      this.currentSource = null;
    }
    if (this.currentHtmlAudio) {
      try {
        this.currentHtmlAudio.onended = null;
        this.currentHtmlAudio.onerror = null;
        this.currentHtmlAudio.pause();
        this.currentHtmlAudio.currentTime = 0;
      } catch {
        // ignore
      }
      this.currentHtmlAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    this._setSpeaking(false);
  }

  async play(clipId, force = false) {
    if (this.muted) return;
    const cfg = VOICE_CLIPS[clipId];
    if (!cfg) return;

    const now = performance.now();
    if (!force && this.lastSpokenId === clipId && now - this.lastSpokenAt < 2500) {
      return;
    }
    this.lastSpokenId = clipId;
    this.lastSpokenAt = now;

    this.stop();

    // Primary path: Web Audio API (100% iOS Safari reliable after unlock!)
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        try {
          await this.ctx.resume();
        } catch {
          // ignore
        }
      }
      const buffer = await this._decodeClip(clipId);
      // Bail out if muted or a newer clip superseded this one while decoding
      if (this.muted || this.lastSpokenId !== clipId) return;

      if (buffer) {
        try {
          const source = this.ctx.createBufferSource();
          source.buffer = buffer;
          const gain = this.ctx.createGain();
          gain.gain.value = 0.96;
          source.connect(gain);
          gain.connect(this.ctx.destination);
          source.onended = () => {
            if (this.currentSource === source) {
              this.currentSource = null;
              this._setSpeaking(false);
            }
          };
          this.currentSource = source;
          this._setSpeaking(true);
          source.start(0);
          return;
        } catch {
          this._setSpeaking(false);
          // fall through to HTMLAudio / TTS fallback
        }
      }
    }

    // Secondary fallback: HTMLAudioElement
    try {
      const audio = new Audio(resolveAssetUrl(cfg.file));
      audio.volume = 0.96;
      audio.onended = () => {
        if (this.currentHtmlAudio === audio) {
          this.currentHtmlAudio = null;
          this._setSpeaking(false);
        }
      };
      audio.onerror = () => {
        if (this.currentHtmlAudio === audio) {
          this.currentHtmlAudio = null;
          this._setSpeaking(false);
        }
      };
      this.currentHtmlAudio = audio;
      await audio.play();
      this._setSpeaking(true);
      return;
    } catch {
      this._setSpeaking(false);
      // fall through to TTS
    }

    this._speakTTS(cfg.text);
  }

  _speakTTS(text) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      utter.rate = 1.08;
      utter.pitch = 1.08;
      utter.volume = 0.95;
      if (this.zhVoice) utter.voice = this.zhVoice;
      utter.onstart = () => this._setSpeaking(true);
      utter.onend = () => this._setSpeaking(false);
      utter.onerror = () => this._setSpeaking(false);
      window.speechSynthesis.speak(utter);
    } catch {
      this._setSpeaking(false);
      // ignore TTS errors
    }
  }
}
