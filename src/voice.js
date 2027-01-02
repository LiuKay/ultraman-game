// Mobile & iOS Safari-proof Voiceover Manager:
// Uses Web Audio API (AudioContext + decodeAudioData) unlocked on the user's first tap,
// guaranteeing 100% reliable voice playback across iPad/iPhone Safari, Android, and Desktop,
// with automatic fallback to HTMLAudio / Chinese Web Speech TTS if needed.

import { fetchAssetArrayBuffer, getCanonicalAssetUrl } from './assetUrls.js';

function resolveAssetUrl(relPath) {
  return getCanonicalAssetUrl(relPath);
}

const V3_DIR = 'audio/voice/v3/';

function v3Clip(id, text, ver = 1) {
  const qs = ver > 1 ? `?v=${ver}` : '';
  return { file: `${V3_DIR}${id}.mp3${qs}`, text, originOnly: true };
}

export const VOICE_CLIPS = {
  // Hero-specific opening transformation prompts (6 Ultraman heroes)
  transform_prompt_dyna_flash: v3Clip('transform_prompt_dyna_flash', '高举一只手，准备变身戴拿奥特曼！'),
  transform_prompt_tiga_multi: v3Clip('transform_prompt_tiga_multi', '高举一只手，准备变身迪迦奥特曼！'),
  transform_prompt_zero_beyond: v3Clip('transform_prompt_zero_beyond', '高举一只手，准备变身无限赛罗奥特曼！'),
  transform_prompt_ginga: v3Clip('transform_prompt_ginga', '高举一只手，准备变身银河奥特曼！'),
  transform_prompt_dyna_strong: v3Clip('transform_prompt_dyna_strong', '高举一只手，准备变身戴拿强壮型！'),
  transform_prompt_dyna_miracle: v3Clip('transform_prompt_dyna_miracle', '高举一只手，准备变身戴拿奇迹型！'),

  // Hero-specific transformation completion / heroic arrival announcements (6 Ultraman heroes)
  transform_done_dyna_flash: v3Clip('transform_done_dyna_flash', '闪光变身成功！戴拿奥特曼，闪亮登场！'),
  transform_done_tiga_multi: v3Clip('transform_done_tiga_multi', '光之复苏！迪迦奥特曼，闪耀登场！'),
  transform_done_zero_beyond: v3Clip('transform_done_zero_beyond', '超越极限！无限赛罗奥特曼，霸气登场！'),
  transform_done_ginga: v3Clip('transform_done_ginga', '未来之光！银河奥特曼，闪耀登场！'),
  transform_done_dyna_strong: v3Clip('transform_done_dyna_strong', '力量爆发！戴拿强壮型，热血登场！'),
  transform_done_dyna_miracle: v3Clip('transform_done_dyna_miracle', '星海奇迹！戴拿奇迹型，闪光登场！'),

  // Hero-specific laser beam ignition shouts (ONLY played when firing starts!)
  beam_fire_dyna_flash: v3Clip('beam_fire_dyna_flash', '索尔捷特光线！', 2),
  beam_fire_tiga_multi: v3Clip('beam_fire_tiga_multi', '哉佩利敖光线！', 2),
  beam_fire_zero_beyond: v3Clip('beam_fire_zero_beyond', '双生赛罗射线！', 2),
  beam_fire_ginga: v3Clip('beam_fire_ginga', '银河十字光线！'),
  beam_fire_dyna_strong: v3Clip('beam_fire_dyna_strong', '加尔奈特轰炸！'),
  beam_fire_dyna_miracle: v3Clip('beam_fire_dyna_miracle', '立波留姆光波！'),

  // Kaiju-specific entrance warnings (3 Kaiju)
  kaiju_appear_gomora_3d: v3Clip('kaiju_appear_gomora_3d', '不好啦！古代怪兽哥莫拉出现啦！准备迎战！'),
  kaiju_appear_five_king: v3Clip('kaiju_appear_five_king', '不好啦！超合体怪兽五帝王出现啦！小心它的巨眼和翅膀！'),
  kaiju_appear_vulcan_classic: v3Clip('kaiju_appear_vulcan_classic', '不好啦！熔岩巨兽出现啦！准备战斗！'),

  // Kaiju signature skill warnings
  skill_five_king_eye: v3Clip('skill_five_king_eye', '小心！五帝王的左手大眼睛要发射激光啦！快摆十字挡住它，或者挥手打断它！'),
  skill_gomora_wave: v3Clip('skill_gomora_wave', '小心！哥莫拉头上的角正在蓄力超振动波！快挥手打碎光环！'),

  // Unified battle & ceremony clips (hero-neutral, same passionate voice timbre)
  wave_barrage: v3Clip('wave_barrage', '开始进攻！双手交替用力挥动，发射弯刀光波！'),
  wave_throw: v3Clip('wave_throw', '注意！怪兽扔出巨石啦！快挥手把它打碎！'),
  wave_jump: v3Clip('wave_jump', '震荡波来啦！双手高举，跳起来躲开！'),
  wave_beam: v3Clip('wave_beam', '能量充满啦！摆出十字手势不要动，发射终极必杀光线！'),
  beam_hit: v3Clip('beam_hit', '必杀光线直接命中目标！太帅啦！'),
  cheer_great: v3Clip('cheer_great', '太棒啦！连击好厉害，继续加油！'),
  kaiju_regen: v3Clip('kaiju_regen', '小心！怪兽正在恢复体力，准备下一波进攻！'),
  victory: v3Clip('victory', '太厉害啦！怪兽被彻底打败啦！你就是最棒的光之小勇士！'),
  defeat: v3Clip('defeat', '别灰心小勇士！举起双手，我们再来挑战一次！'),
  rest_reminder: v3Clip(
    'rest_reminder',
    '小勇士太棒啦！奥特曼的能量已经用完，要回光之国充能休息哦。你也休息一下眼睛，喝口水，我们下次再一起守护地球吧！'
  ),
};

const UNIVERSAL_CLIP_IDS = [
  'wave_barrage',
  'wave_throw',
  'wave_jump',
  'wave_beam',
  'beam_hit',
  'cheer_great',
  'kaiju_regen',
  'victory',
  'defeat',
  'rest_reminder',
];

export class VoiceManager {
  constructor() {
    this.muted = false;
    this.ctx = null;
    this.rawBuffers = new Map(); // clipId -> ArrayBuffer
    this.decodedBuffers = new Map(); // clipId -> AudioBuffer
    this.decodingPromises = new Map(); // clipId -> Promise<AudioBuffer|null>
    this.currentSource = null;
    this.currentHtmlAudio = null;
    this.zhVoice = null;
    this.lastSpokenId = null;
    this.lastSpokenAt = 0;
    this._playToken = 0;
    this._prefetchedIds = new Set();
    this.onSpeakingChange = null;
    this._isSpeaking = false;

    this._initTTS();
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

  resolveHeroClipId(prefix, heroId) {
    const candidate = `${prefix}_${heroId}`;
    if (VOICE_CLIPS[candidate]) return candidate;
    return `${prefix}_dyna_flash`;
  }

  resolveKaijuClipId(prefix, kaijuId) {
    const candidate = `${prefix}_${kaijuId}`;
    if (VOICE_CLIPS[candidate]) return candidate;
    return `${prefix}_gomora_3d`;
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

  prefetchHeroClips(heroId) {
    this._prefetchIds([
      this.resolveHeroClipId('transform_prompt', heroId),
      this.resolveHeroClipId('transform_done', heroId),
      this.resolveHeroClipId('beam_fire', heroId),
    ]);
  }

  prefetchKaijuClips(kaijuId) {
    const ids = [this.resolveKaijuClipId('kaiju_appear', kaijuId)];
    if (kaijuId === 'five_king') ids.push('skill_five_king_eye');
    if (kaijuId === 'gomora_3d') ids.push('skill_gomora_wave');
    this._prefetchIds(ids);
  }

  // Smart prefetch: only fetch clips needed for the active Hero + Kaiju match (keeps mobile bandwidth lean!)
  prefetchForMatch(heroId = 'dyna_flash', kaijuId = 'gomora_3d') {
    this.prefetchHeroClips(heroId);
    this.prefetchKaijuClips(kaijuId);
    this._prefetchIds(UNIVERSAL_CLIP_IDS);
  }

  // Backwards-compatible hook called when pose preload finishes
  prefetchRemaining(heroId = 'dyna_flash', kaijuId = 'gomora_3d') {
    this.prefetchForMatch(heroId, kaijuId);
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
    this._playToken += 1;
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

  playHero(prefix, heroId, force = false, options = {}) {
    return this.play(this.resolveHeroClipId(prefix, heroId), force, options);
  }

  playKaiju(prefix, kaijuId, force = false, options = {}) {
    return this.play(this.resolveKaijuClipId(prefix, kaijuId), force, options);
  }

  async play(clipId, force = false, options = {}) {
    const { onEnded } = options || {};
    const cfg = VOICE_CLIPS[clipId];
    if (this.muted || !cfg) {
      onEnded?.();
      return;
    }

    const now = performance.now();
    if (!force && this.lastSpokenId === clipId && now - this.lastSpokenAt < 2500) {
      onEnded?.();
      return;
    }
    this.lastSpokenId = clipId;
    this.lastSpokenAt = now;

    this.stop();
    const token = this._playToken;
    let endedFired = false;
    const finish = () => {
      if (endedFired) return;
      endedFired = true;
      if (token === this._playToken) {
        onEnded?.();
      }
    };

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
      if (this.muted || token !== this._playToken) return;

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
            finish();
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
        finish();
      };
      audio.onerror = () => {
        if (this.currentHtmlAudio === audio) {
          this.currentHtmlAudio = null;
          this._setSpeaking(false);
        }
        finish();
      };
      this.currentHtmlAudio = audio;
      await audio.play();
      if (token !== this._playToken) {
        audio.pause();
        return;
      }
      this._setSpeaking(true);
      return;
    } catch {
      this._setSpeaking(false);
      // fall through to TTS
    }

    if (this.muted || token !== this._playToken) return;
    this._speakTTS(cfg.text, finish);
  }

  _speakTTS(text, onEnded = null) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onEnded?.();
      return;
    }
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      utter.rate = 1.08;
      utter.pitch = 1.08;
      utter.volume = 0.95;
      if (this.zhVoice) utter.voice = this.zhVoice;
      utter.onstart = () => this._setSpeaking(true);
      utter.onend = () => {
        this._setSpeaking(false);
        onEnded?.();
      };
      utter.onerror = () => {
        this._setSpeaking(false);
        onEnded?.();
      };
      window.speechSynthesis.speak(utter);
    } catch {
      this._setSpeaking(false);
      onEnded?.();
    }
  }
}
