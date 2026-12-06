/** Choosing the engine and planning device jobs: pure logic, so every branch is tested here without a browser. */
import { describe, expect, it } from 'vitest';
import {
  animationFrames, animationVerdict, audioFormatBlocker, audioNeedsEncode, AUTO_DEVICE_MAX_BYTES, bitrateForCrf, chooseEngine, correctedBitrate, deviceStatus, deviceVerdict, DEVICE_HARD_MAX_BYTES, engineRows, keepContainer,
  missedTarget, NO_CAPS, offlineAfterFallback, pickAudioCodec, pickVideoCodec, planAudioConvert, planBurn, planCompress, planConvert, planCrop, planExtractAudio, planMute, planResize, planRotate, planSoftSubs, planSpeed, planTrim, planTrimJob,
  quantizerFor, scaledSize, sizeMiss, softContainer, UNREADABLE, videoBitrateForSize, videoNeedsEncode, type DeviceCaps, type DeviceJob, type MediaProbe, type Plan,
} from './_engine';

const CHROME: DeviceCaps = { webcodecs: true, video: ['avc', 'vp9', 'av1', 'vp8'], audio: ['aac', 'opus', 'pcm'] };
const SAFARI: DeviceCaps = { webcodecs: true, video: ['avc', 'hevc'], audio: ['aac', 'pcm'] };
const probe = (over: Partial<MediaProbe> = {}): MediaProbe => ({ container: 'mp4', size: 50e6, duration: 60, videoTracks: 1, audioTracks: 1,
  video: { codec: 'avc', width: 1920, height: 1080, fps: 30, rotation: 0, decodable: true }, audio: { codec: 'aac', sampleRate: 48000, channels: 2, decodable: true }, ...over });
const job = (p: Plan): DeviceJob => { if (!p.ok) throw new Error(`plan refused: ${p.reason}`); return p.job; };
const reason = (p: { ok: boolean; reason?: string }) => p.reason ?? '';
const video = (j: DeviceJob) => { if (j.video === 'drop') throw new Error('no video step'); return j.video; };
const audio = (j: DeviceJob) => { if (j.audio === 'drop') throw new Error('no audio step'); return j.audio; };

describe('choosing the engine', () => {
  const ok = { ok: true as const }, cannot = { ok: false as const, reason: 'This device has no AV1 encoder.' };
  it('uses this device automatically when it can do the job and the file is of reasonable size', () => {
    expect(chooseEngine('auto', ok, 200e6)).toEqual({ engine: 'device', reason: 'This device can do this job, so nothing is uploaded.', fellBack: false });
    expect(chooseEngine('auto', ok, AUTO_DEVICE_MAX_BYTES).engine).toBe('device');
  });
  it('falls back to the backend and says why', () => {
    expect(chooseEngine('auto', cannot, 200e6)).toEqual({ engine: 'backend', reason: 'This device has no AV1 encoder.', fellBack: true });
    const big = chooseEngine('auto', ok, AUTO_DEVICE_MAX_BYTES + 1);
    expect(big.engine).toBe('backend'); expect(big.fellBack).toBe(true); expect(big.reason).toMatch(/larger than 1 GB.*memory/);
    expect(offlineAfterFallback(big)).toMatch(/needs the Devvy backend, which is not running\. The file is larger than 1 GB/);
  });
  it('honours an explicit choice, and never turns "This device" into an upload', () => {
    expect(chooseEngine('backend', cannot, 1)).toMatchObject({ engine: 'backend', fellBack: false });
    expect(chooseEngine('backend', ok, 1).reason).toBe('You chose the backend (ffmpeg).');
    expect(chooseEngine('device', ok, AUTO_DEVICE_MAX_BYTES + 1)).toMatchObject({ engine: 'device', fellBack: false });   // over 1 GB is allowed when asked for
    expect(() => chooseEngine('device', cannot, 1)).toThrow(/cannot run on this device\. This device has no AV1 encoder\. Set Engine to Automatic or Backend/);
    expect(() => chooseEngine('device', ok, DEVICE_HARD_MAX_BYTES + 1)).toThrow(/larger than 2 GB/);
  });
  it('labels the result with the engine and the reason', () => {
    expect(engineRows(chooseEngine('auto', cannot, 1), ['a note'])).toEqual([{ label: 'Engine', value: 'Backend (ffmpeg)', hint: 'This device has no AV1 encoder.' }, { label: 'Note', value: 'a note' }]);
    expect(engineRows(chooseEngine('auto', ok, 1), ['a', 'b']).map((r) => r.label)).toEqual(['Engine', 'Note 1', 'Note 2']);
    expect(engineRows(chooseEngine('auto', ok, 1))[0].value).toBe('This device (WebCodecs)');
  });
});

describe('what this device can do with a file', () => {
  it('needs nothing but a readable file to copy', () => {
    const mute = job(planMute('clip.mp4', probe()));
    expect(deviceVerdict(mute, probe(), NO_CAPS)).toMatchObject({ ok: true, encodesVideo: false, encodesAudio: false });
    expect(reason(deviceVerdict(mute, null, CHROME))).toBe(UNREADABLE);
    expect(reason(planMute('clip.mp4', probe({ video: null })))).toBe('This file has no video track.');
  });
  it('needs WebCodecs, a decoder and a fitting encoder to re-encode', () => {
    const resize = job(planResize({ width: 0, height: 720 }, 'clip.mp4', probe(), CHROME));
    expect(deviceVerdict(resize, probe(), CHROME)).toMatchObject({ ok: true, encodesVideo: true, encodesAudio: false, vcodec: 'avc' });
    expect(reason(deviceVerdict(resize, probe(), NO_CAPS))).toMatch(/no WebCodecs video encoder/);
    expect(reason(deviceVerdict(resize, probe({ video: { ...probe().video!, codec: 'hevc', decodable: false } }), CHROME))).toBe('This device cannot decode the video in this file (H.265).');
    // An HEVC phone video that Chrome can decode but not encode is re-encoded as H.264.
    const hevc = probe({ video: { ...probe().video!, codec: 'hevc' } });
    expect(deviceVerdict(job(planResize({ width: 0, height: 720 }, 'clip.mp4', hevc, CHROME)), hevc, CHROME)).toMatchObject({ ok: true, vcodec: 'avc' });
    expect(deviceVerdict(job(planResize({ width: 0, height: 720 }, 'clip.mp4', hevc, SAFARI)), hevc, SAFARI)).toMatchObject({ ok: true, vcodec: 'hevc' });
    // WebM only takes VP8, VP9 and AV1: Safari has none of them.
    const webm = probe({ container: 'webm', video: { ...probe().video!, codec: 'vp9' }, audio: { ...probe().audio!, codec: 'opus' } });
    expect(reason(deviceVerdict(job(planResize({ width: 0, height: 720 }, 'clip.webm', webm, SAFARI)), webm, SAFARI))).toBe('This device has no VP9 encoder.');
  });
  it('picks codecs: the one asked for, else the source codec, else the first that fits', () => {
    expect(pickVideoCodec('av1', probe().video!, 'mp4', CHROME)).toBe('av1');
    expect(pickVideoCodec('hevc', probe().video!, 'mp4', CHROME)).toBeNull();
    expect(pickVideoCodec('avc', probe().video!, 'webm', CHROME)).toBeNull();          // H.264 does not fit in WebM
    expect(pickVideoCodec(undefined, probe().video!, 'webm', CHROME)).toBe('vp9');
    expect(pickAudioCodec(undefined, probe().audio!, 'webm', CHROME)).toBe('opus');
    expect(pickAudioCodec(undefined, { ...probe().audio!, codec: 'mp3' }, 'mp4', CHROME)).toBe('aac');   // MP3 cannot be encoded here, so a re-encode makes AAC
    expect(pickAudioCodec('flac', probe().audio!, 'flac', CHROME)).toBeNull();
    expect(pickAudioCodec(undefined, { ...probe().audio!, codec: 'pcm-s16' }, 'wav', NO_CAPS)).toBe('pcm');
  });
  it('knows which changes force a re-encode', () => {
    const v = probe().video!, a = probe().audio!;
    expect(videoNeedsEncode({}, v, 'mp4')).toBe(false); expect(videoNeedsEncode({}, v, 'webm')).toBe(true);
    expect(videoNeedsEncode({ rotate: 90, rotateByFlag: true }, v, 'mp4')).toBe(false); expect(videoNeedsEncode({ rotate: 90, rotateByFlag: true }, v, 'mkv')).toBe(true);
    for (const step of [{ width: 640 }, { crop: { left: 0, top: 0, width: 10, height: 10 } }, { frameRate: 15 }, { flip: true }, { speed: 2 }, { codec: 'vp9' as const }, { quantizer: 20 }, { force: true }]) expect(videoNeedsEncode(step, v, 'mp4'), JSON.stringify(step)).toBe(true);
    expect(videoNeedsEncode({ codec: 'avc', speed: 1 }, v, 'mp4')).toBe(false);
    expect(audioNeedsEncode({}, a, 'mp4')).toBe(false); expect(audioNeedsEncode({}, a, 'webm')).toBe(true);
    expect(audioNeedsEncode({ channels: 1 }, a, 'mp4')).toBe(true); expect(audioNeedsEncode({ codec: 'opus' }, a, 'mp4')).toBe(true); expect(audioNeedsEncode({ codec: 'aac' }, a, 'm4a')).toBe(false);
  });
});

describe('trimming', () => {
  const base = { duration: 60, fps: 30 };
  it('copies whole groups of pictures when both cuts fall on keyframes, and stays exact', () => {
    const p = planTrim({ ...base, start: 10, end: 20, mode: 'precise', keyBeforeStart: 10, keyBeforeEnd: 20 });
    expect(p).toMatchObject({ wholeGops: true, startsAt: 10, endsAt: 20 }); expect(p.note).toMatch(/copied without re-encoding and the cut is still exact/);
    expect(planTrim({ ...base, start: 10.01, end: 0, mode: 'precise', keyBeforeStart: 10, keyBeforeEnd: null })).toMatchObject({ wholeGops: true, endsAt: 60 });   // within half a frame, to the end
    expect(planTrim({ ...base, start: 10, end: 59.99, mode: 'precise', keyBeforeStart: 10, keyBeforeEnd: 58 }).wholeGops).toBe(true);                               // the end is the end of the file
  });
  it('re-encodes when either cut is between keyframes', () => {
    expect(planTrim({ ...base, start: 10.5, end: 20, mode: 'precise', keyBeforeStart: 10, keyBeforeEnd: 20 })).toMatchObject({ wholeGops: false, startsAt: 10.5, note: 'Re-encoded so the cut lands on the exact frame.' });
    expect(planTrim({ ...base, start: 10, end: 20.5, mode: 'precise', keyBeforeStart: 10, keyBeforeEnd: 20 }).wholeGops).toBe(false);
    expect(planTrim({ ...base, start: 10, end: 20, mode: 'precise', keyBeforeStart: null, keyBeforeEnd: 20 }).wholeGops).toBe(false);
  });
  it('lets a fast cut start early at the keyframe and says by how much', () => {
    const p = planTrim({ ...base, start: 12.4, end: 20, mode: 'fast', keyBeforeStart: 10, keyBeforeEnd: 18 });
    expect(p).toMatchObject({ wholeGops: true, startsAt: 10, endsAt: 20 }); expect(p.note).toMatch(/starts 2\.40 s early/);
    expect(planTrim({ ...base, start: 10, end: 20, mode: 'fast', keyBeforeStart: 10, keyBeforeEnd: 20 }).note).toMatch(/In point is on a keyframe/);
    expect(() => planTrim({ ...base, start: 20, end: 10, mode: 'precise', keyBeforeStart: 20, keyBeforeEnd: 10 })).toThrow(/Out point must be after/);
  });
  it('plans the job: a fast cut never needs a codec; an exact cut needs one only between keyframes', () => {
    const fast = job(planTrimJob({ start: 5, end: 9, mode: 'fast' }, 'clip.mov', probe(), NO_CAPS));
    expect(fast).toMatchObject({ container: 'mov', cut: 'keyframe', trim: { start: 5, end: 9 } });
    expect(deviceVerdict(fast, probe(), NO_CAPS)).toMatchObject({ ok: true, encodesVideo: false });
    const exact = job(planTrimJob({ start: 5, end: 0, mode: 'precise' }, 'clip.mp4', probe(), CHROME));
    expect(exact).toMatchObject({ cut: 'exact', trim: { start: 5 } }); expect(exact.trim).not.toHaveProperty('end'); expect(video(exact).quantizer).toBe(18);
    expect(deviceVerdict(exact, probe(), NO_CAPS, true)).toMatchObject({ ok: true, encodesVideo: false, encodesAudio: false });     // on keyframes: a copy, anywhere
    expect(reason(deviceVerdict(exact, probe(), NO_CAPS, false))).toMatch(/does not fall on keyframes.*no WebCodecs video encoder/);
    expect(reason(deviceVerdict(exact, probe(), NO_CAPS))).toMatch(/WebCodecs/);                                                 // not known yet: assume the worst
    expect(deviceVerdict(exact, probe(), CHROME, false)).toMatchObject({ ok: true, encodesVideo: true, vcodec: 'avc' });
    // A fast cut cannot move a codec into a container that does not hold it.
    expect(reason(planTrimJob({ start: 1, end: 2, mode: 'fast' }, 'clip.webm', probe(), CHROME))).toBe('H.264 cannot be copied into WEBM on this device.');
  });
});

describe('quality and size', () => {
  it('turns a CRF into a quantiser for each codec and a fallback bitrate', () => {
    expect([quantizerFor('avc', 23), quantizerFor('hevc', 23), quantizerFor('vp9', 23), quantizerFor('av1', 51), quantizerFor('avc', 99)]).toEqual([23, 25, 28, 63, 51]);
    const b = bitrateForCrf(1920, 1080, 30, 23);
    expect(b).toBeGreaterThan(5e6); expect(b).toBeLessThan(8e6);                    // about 6 Mbit/s for 1080p30 at CRF 23
    expect(bitrateForCrf(1920, 1080, 30, 29)).toBeCloseTo(b / 2, -4);               // six CRF steps halve it
    expect(bitrateForCrf(1920, 1080, 30, 23, 'av1')).toBeLessThan(b);
    expect(bitrateForCrf(64, 48, 10, 40)).toBe(150_000);                            // never absurdly low
  });
  it('works out a bitrate from a target size, leaving room for sound and container', () => {
    expect(videoBitrateForSize(25 * 1024 * 1024, 60, 128_000)).toBe(Math.floor(25 * 1024 * 1024 * 8 / 60 * 0.97 - 128_000));
    expect(() => videoBitrateForSize(1e6, 0, 0)).toThrow(/length of this video could not be read/);
  });
  it('spots a miss of more than 5% either way and corrects the bitrate in proportion', () => {
    expect(missedTarget(1_049_000, 1_000_000)).toBe(false); expect(missedTarget(1_051_000, 1_000_000)).toBe(true); expect(missedTarget(940_000, 1_000_000)).toBe(true);
    expect(sizeMiss(1_200_000, 1_000_000)).toBeCloseTo(0.2);
    // 20% over with 100 kB of sound: the video part must shrink from 1.1 MB to 0.88 MB.
    expect(correctedBitrate(1_000_000, 1_200_000, 1_000_000, 100_000)).toBe(Math.floor(1_000_000 * 880_000 / 1_100_000));
    expect(correctedBitrate(1_000_000, 800_000, 1_000_000, 0)).toBe(1_225_000);    // under: raise it, aiming 2% inside
    expect(correctedBitrate(50_000, 10_000_000, 1_000_000, 0)).toBe(40_000);        // never below the floor
  });
  it('scales to a height limit or an explicit size on even pixels, without enlarging by accident', () => {
    expect(scaledSize(1920, 1080, { maxHeight: 720 })).toEqual({ width: 1280, height: 720, changed: true });
    expect(scaledSize(1280, 720, { maxHeight: 1080 })).toEqual({ width: 1280, height: 720, changed: false });
    expect(scaledSize(1920, 1080, { width: 641 })).toEqual({ width: 642, height: 360, changed: true });
    expect(scaledSize(1920, 1080, { width: 500, height: 500 })).toEqual({ width: 500, height: 500, changed: true });
    expect(scaledSize(1080, 1920, { height: 3840 })).toMatchObject({ width: 2160, height: 3840 });
  });
});

describe('plans for each job', () => {
  it('converts: remux copies, presets encode, and ffmpeg-only requests are refused with the reason', () => {
    const remux = job(planConvert({ format: 'mkv', codec: 'auto', audio_codec: 'auto', audio_track: 'first', subtitles: 'none', metadata: 'keep' }, probe(), NO_CAPS));
    expect(remux).toMatchObject({ container: 'mkv', video: {}, audio: {}, tags: 'keep' });
    expect(deviceVerdict(remux, probe(), NO_CAPS)).toMatchObject({ ok: true, encodesVideo: false, encodesAudio: false });
    const web = job(planConvert({ format: 'mp4', codec: 'h264', audio_codec: 'aac', max_height: 720, quality: 'medium', audio_kbps: 160, audio_track: 'first', metadata: 'strip', preset: 'slow' }, probe(), CHROME));
    expect(video(web)).toMatchObject({ codec: 'avc', width: 1280, height: 720, quantizer: 23 }); expect(web.tags).toBe('strip'); expect(web.notes.join(' ')).toMatch(/Encoder effort has no effect/);
    expect(audio(web)).toEqual({ codec: 'aac' });                                    // already AAC: copied, so no bitrate
    const webm = job(planConvert({ format: 'webm', codec: 'vp9', audio_codec: 'opus', quality: 'high', audio_kbps: 128, audio_track: 'first' }, probe(), CHROME));
    expect(video(webm)).toMatchObject({ codec: 'vp9', quantizer: 22 }); expect(audio(webm)).toEqual({ codec: 'opus', bitrate: 128_000 });
    expect(reason(deviceVerdict(webm, probe(), SAFARI))).toBe('This device has no VP9 encoder.');
    const sameCodec = job(planConvert({ format: 'mp4', codec: 'h264', audio_codec: 'auto', audio_track: 'none' }, probe(), CHROME));
    expect(sameCodec.audio).toBe('drop'); expect(deviceVerdict(sameCodec, probe(), CHROME)).toMatchObject({ encodesVideo: false });   // H.264 into MP4 with nothing else changed is a copy
    expect(reason(planConvert({ format: 'mov', codec: 'prores', audio_codec: 'pcm' }, probe(), CHROME))).toBe('ProRes can only be encoded by ffmpeg.');
    expect(reason(planConvert({ format: 'mp4', codec: 'auto', audio_codec: 'mp3' }, probe(), CHROME))).toBe('MP3 sound can only be encoded by ffmpeg.');
    expect(reason(planConvert({ format: 'mkv', codec: 'auto', audio_codec: 'auto', subtitles: 'all' }, probe(), CHROME))).toBe('Keeping subtitle tracks from the file needs ffmpeg.');
    expect(reason(planConvert({ format: 'webm', codec: 'copy', audio_codec: 'auto' }, probe(), CHROME))).toBe('H.264 does not fit in WEBM, so it cannot be copied.');
    expect(reason(planConvert({ format: 'mp4', codec: 'auto', audio_codec: 'auto', audio_track: '3' }, probe(), CHROME))).toBe('This file has only 1 audio track.');
    expect(audio(job(planConvert({ format: 'mkv', codec: 'auto', audio_codec: 'auto', audio_track: 'all' }, probe({ audioTracks: 3 }), CHROME))).track).toBe('all');
  });
  it('compresses by quality or to a size', () => {
    const q = planCompress({ codec: 'h264', crf: 28, max_height: 0, fps: 0, audio_kbps: 128, target_mb: 0 }, probe(), CHROME);
    expect(video(job(q))).toMatchObject({ codec: 'avc', force: true, quantizer: 28 }); expect(audio(job(q))).toEqual({ codec: 'aac', force: true, bitrate: 128_000 }); expect(q.targetBytes).toBeUndefined();
    expect(job(q).notes.join(' ')).toMatch(/constant quantiser, not ffmpeg's CRF/);
    const s = planCompress({ codec: 'vp9', crf: 23, max_height: 720, fps: 24, audio_kbps: 0, target_mb: 8 }, probe(), CHROME);
    expect(job(s).container).toBe('webm'); expect(job(s).audio).toBe('drop'); expect(s.targetBytes).toBe(8 * 1024 * 1024);
    expect(video(job(s))).toMatchObject({ codec: 'vp9', width: 1280, height: 720, frameRate: 24, bitrate: videoBitrateForSize(8 * 1024 * 1024, 60, 0) }); expect(video(job(s)).quantizer).toBeUndefined();
    expect(job(s).notes.join(' ')).toMatch(/no two-pass.*encoded once more.*5%/);
    expect(() => planCompress({ codec: 'h264', crf: 23, audio_kbps: 128, target_mb: 0.5 }, probe({ duration: 3600 }), CHROME)).toThrow(/target size is too small/);
    expect(video(job(planCompress({ codec: 'h264', crf: 23, fps: 60, audio_kbps: 0, target_mb: 0 }, probe(), CHROME))).frameRate).toBeUndefined();   // never raises the frame rate
  });
  it('resizes, rotates, mutes and changes speed', () => {
    expect(video(job(planResize({ width: 0, height: 480 }, 'a.mkv', probe(), CHROME)))).toMatchObject({ force: true, width: 854, height: 480, codec: 'avc', quantizer: 20 });
    expect(job(planResize({ width: 0, height: 480 }, 'a.avi', probe(), CHROME)).container).toBe('mp4');
    const flag = job(planRotate({ rotation: '90', lossless: true }, 'a.mov', probe(), NO_CAPS));
    expect(video(flag)).toEqual({ rotate: 90, rotateByFlag: true }); expect(deviceVerdict(flag, probe(), NO_CAPS)).toMatchObject({ ok: true, encodesVideo: false });
    expect(reason(planRotate({ rotation: '90', lossless: true }, 'a.mkv', probe(), CHROME))).toMatch(/only MP4 and MOV/);
    expect(video(job(planRotate({ rotation: '270', lossless: false }, 'a.mp4', probe(), CHROME)))).toMatchObject({ rotate: 270, force: true });
    expect(video(job(planRotate({ rotation: 'flip-h', lossless: true }, 'a.mp4', probe(), CHROME)))).toMatchObject({ flip: true, force: true });       // a mirror is never a flag
    expect(video(job(planRotate({ rotation: 'flip-v', lossless: false }, 'a.mp4', probe(), CHROME)))).toMatchObject({ rotate: 180, flip: true });
    const fast = job(planSpeed({ speed: 2, keepAudio: true }, 'a.mp4', probe(), CHROME));
    expect(video(fast)).toMatchObject({ speed: 2, speedFps: 30, force: true }); expect(video(fast).frameRate).toBeUndefined(); expect(audio(fast)).toMatchObject({ speed: 2, codec: 'aac', force: true }); expect(fast.notes[0]).toMatch(/WSOLA/);
    const slow = job(planSpeed({ speed: 0.5, keepAudio: false }, 'a.mp4', probe(), CHROME));
    expect(video(slow).speedFps).toBeUndefined(); expect(slow.audio).toBe('drop'); expect(slow.notes).toEqual([]);
    expect(reason(planSpeed({ speed: 2, keepAudio: true }, 'a.mp4', probe({ duration: 3000 }), CHROME))).toMatch(/over 45 minutes with sound are sent to the backend/);
    expect(planSpeed({ speed: 2, keepAudio: false }, 'a.mp4', probe({ duration: 3000 }), CHROME).ok).toBe(true);
    expect(() => planSpeed({ speed: 9, keepAudio: true }, 'a.mp4', probe(), CHROME)).toThrow(/between 0\.25x and 4x/);
  });
  it('crops, with or without the trim', () => {
    const c = job(planCrop({ x: 100, y: 0, width: 1080, height: 1080 }, 'a.mp4', probe(), CHROME));
    expect(video(c)).toMatchObject({ crop: { left: 100, top: 0, width: 1080, height: 1080 }, force: true }); expect(c.trim).toBeUndefined();
    expect(job(planCrop({ x: 0, y: 0, width: 100, height: 100, start: 2, end: 0 }, 'a.mp4', probe(), CHROME)).trim).toEqual({ start: 2 });
    expect(() => planCrop({ x: 1000, y: 0, width: 1080, height: 1080 }, 'a.mp4', probe(), CHROME)).toThrow(/outside the picture/);
  });
  it('extracts audio: a copy needs no encoder; MP3 and Vorbis are refused with the reason', () => {
    expect(job(planExtractAudio({ format: 'copy', bitrate: 192, track: 1 }, probe(), NO_CAPS))).toMatchObject({ container: 'm4a', video: 'drop', audio: {} });
    expect(job(planExtractAudio({ format: 'copy', bitrate: 192, track: 2 }, probe({ audioTracks: 2, audio: { ...probe().audio!, codec: 'opus' } }), NO_CAPS))).toMatchObject({ container: 'ogg', audio: { track: 2 } });
    expect(reason(planExtractAudio({ format: 'copy', bitrate: 192, track: 1 }, probe({ audio: { ...probe().audio!, codec: 'ac3' } }), CHROME))).toMatch(/ac3 soundtrack cannot be copied/);
    expect(job(planExtractAudio({ format: 'opus', bitrate: 96, track: 1 }, probe(), CHROME))).toMatchObject({ container: 'ogg', audio: { codec: 'opus', force: true, bitrate: 96_000 } });
    expect(job(planExtractAudio({ format: 'wav', bitrate: 192, track: 1, bitDepth: 24 }, probe(), NO_CAPS))).toMatchObject({ container: 'wav', audio: { codec: 'pcm', bitDepth: 24 } });
    expect(reason(planExtractAudio({ format: 'mp3', bitrate: 192, track: 1 }, probe(), CHROME))).toMatch(/no freely licensed MP3 encoder for browsers.*backend/);
    expect(reason(planExtractAudio({ format: 'ogg', bitrate: 192, track: 1 }, probe(), CHROME))).toMatch(/no Vorbis encoder/);
    expect(reason(planExtractAudio({ format: 'flac', bitrate: 192, track: 1 }, probe(), CHROME))).toBe('This browser has no FLAC encoder.');
    expect(reason(planExtractAudio({ format: 'm4a', bitrate: 192, track: 1 }, probe(), NO_CAPS))).toBe('This browser has no WebCodecs audio encoder.');
    expect(() => planExtractAudio({ format: 'copy', bitrate: 192, track: 4 }, probe(), CHROME)).toThrow(/only 1 audio track/);
  });
  it('converts audio, and says which formats it cannot make here', () => {
    const p = { format: 'm4a', bitrate: 192, sampleRate: 44100, channels: 1, stripTags: true, bitDepth: 16 as const };
    expect(job(planAudioConvert(p, probe({ video: null }), CHROME))).toEqual({ container: 'm4a', video: 'drop', audio: { codec: 'aac', force: true, bitrate: 192_000, channels: 1, sampleRate: 44100 }, tags: 'strip', notes: [] });
    expect(audio(job(planAudioConvert({ ...p, format: 'wav', sampleRate: 48000, channels: 2, bitDepth: 32 }, probe(), NO_CAPS)))).toEqual({ codec: 'pcm', force: true, bitrate: 192_000, bitDepth: 32 });
    expect(reason(planAudioConvert({ ...p, format: 'mp3' }, probe(), CHROME))).toMatch(/MP3 cannot be encoded on this device/);
    expect(reason(planAudioConvert({ ...p, channels: 0 }, probe({ audio: { ...probe().audio!, channels: 6 } }), CHROME))).toMatch(/Surround sound/);
    expect(audioFormatBlocker('wav', NO_CAPS)).toBe(''); expect(audioFormatBlocker('opus', CHROME)).toBe(''); expect(audioFormatBlocker('opus', SAFARI)).toBe('This browser has no Opus encoder.');
    expect(audioFormatBlocker('wma', CHROME)).toMatch(/only made by the backend/);
  });
  it('adds subtitles: burning needs an encoder and a canvas; a track needs neither', () => {
    const burn = job(planBurn({}, 'a.mp4', probe(), CHROME, true));
    expect(video(burn)).toMatchObject({ force: true, codec: 'avc' }); expect(burn.audio).toEqual({}); expect(burn.notes[0]).toMatch(/drawn by the browser/);
    expect(reason(planBurn({}, 'a.mp4', probe(), CHROME, false))).toMatch(/cannot draw on video frames/);
    expect(job(planBurn({ start: 3, end: 9 }, 'a.mp4', probe(), CHROME, true)).trim).toEqual({ start: 3, end: 9 });
    const soft = job(planSoftSubs({ format: 'same' }, 'a.mov', probe()));
    expect(soft).toMatchObject({ container: 'mp4', video: {}, audio: {} }); expect(soft.notes[0]).toMatch(/MOV files cannot carry a subtitle track on this device/);
    expect(deviceVerdict(soft, probe(), NO_CAPS)).toMatchObject({ ok: true, encodesVideo: false });
    expect(job(planSoftSubs({ format: 'mkv', start: 2 }, 'a.mp4', probe()))).toMatchObject({ container: 'mkv', cut: 'keyframe', trim: { start: 2 } });
    expect(reason(planSoftSubs({ format: 'webm' }, 'a.mp4', probe()))).toMatch(/H\.264 does not fit in WEBM.*Choose MKV/);
    expect([softContainer('same', 'a.mov'), softContainer('same', 'a.webm'), softContainer('mkv', 'a.mp4'), softContainer('same', 'a.avi')]).toEqual(['mp4', 'webm', 'mkv', 'mp4']);
    expect([keepContainer('a.MKV'), keepContainer('a.m4v'), keepContainer('noext')]).toEqual(['mkv', 'mp4', 'mp4']);
  });
  it('makes animations here unless the format, the decoder or the length says otherwise', () => {
    expect(animationFrames({ start: 2, end: 7, duration: 60, fps: 12, speed: 1 })).toBe(60);
    expect(animationFrames({ start: 0, end: 0, duration: 10, fps: 10, speed: 2 })).toBe(50);
    expect(animationVerdict({ format: 'gif', frames: 60 }, probe(), true)).toEqual({ ok: true });
    expect(reason(animationVerdict({ format: 'apng', frames: 60 }, probe(), true))).toBe('APNG is only written by ffmpeg.');
    expect(reason(animationVerdict({ format: 'webp', frames: 60 }, probe(), false))).toMatch(/cannot encode WebP pictures/);
    expect(reason(animationVerdict({ format: 'gif', frames: 5000 }, probe(), true))).toMatch(/5,000 frames; over 2,000 is sent to the backend/);
    expect(reason(animationVerdict({ format: 'gif', frames: 60 }, probe({ video: { ...probe().video!, decodable: false } }), true))).toMatch(/cannot decode the video/);
    expect(reason(animationVerdict({ format: 'gif', frames: 60 }, null, true))).toBe(UNREADABLE);
  });
});

describe('progress', () => {
  it('reports percent, time left and speed relative to playback', () => {
    expect(deviceStatus(0.25, 10, 30, 'Encoding')).toEqual({ state: 'running', percent: 25, eta: 30, speed: 3, stage: 'Encoding' });
    expect(deviceStatus(null, 0, 0, 'Reading')).toEqual({ state: 'running', percent: null, eta: null, speed: null, stage: 'Reading' });
    expect(deviceStatus(1.4, 2, 0, 'x').percent).toBe(100);
  });
});
