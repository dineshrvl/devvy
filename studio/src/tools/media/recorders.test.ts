import { describe, expect, it } from 'vitest';
import { countdownSteps, coverSource, deviceChoices, explainError, extFor, KIND_BY_SLUG, missingApi, pickMime, pipRect, recordingName, saveChoices, saveNote, savePlan, timer } from './_recorder';
import tool from './recorders';

describe('Recorders', () => {
  it('opens the right recorder for each alias', () => {
    expect(tool.aliases!.map((a) => KIND_BY_SLUG[a.id])).toEqual(['screen', 'webcam', 'voice']);
    expect(typeof tool.view).toBe('function');
  });
  it('picks the first supported recording format', () => {
    expect(pickMime('screen', () => true)).toBe('video/webm;codecs=vp9,opus');
    expect(pickMime('webcam', (t) => t.startsWith('video/mp4'))).toBe('video/mp4;codecs=avc1.42E01E,mp4a.40.2');
    expect(pickMime('voice', (t) => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickMime('voice', () => false)).toBe('');
    expect(pickMime('voice', () => { throw new Error('boom'); })).toBe('');
  });
  it('names files by kind, time and container', () => {
    const at = new Date(2026, 0, 5, 9, 3, 7);
    expect(recordingName('screen', 'video/webm;codecs=vp9,opus', at)).toBe('screen-recording-20260105-090307.webm');
    expect(recordingName('voice', 'audio/mp4', at)).toBe('voice-recording-20260105-090307.m4a');
    expect(extFor('video/mp4;codecs=avc1', 'webcam')).toBe('mp4'); expect(extFor('audio/ogg;codecs=opus', 'voice')).toBe('ogg'); expect(extFor('', 'voice')).toBe('webm');
  });
  it('formats the timer', () => {
    expect(timer(0)).toBe('00:00'); expect(timer(75_400)).toBe('01:15'); expect(timer(3_675_000)).toBe('1:01:15'); expect(timer(-5)).toBe('00:00');
  });
  it('says clearly when an API is missing', () => {
    const full = { mediaDevices: { getUserMedia: () => {}, getDisplayMedia: () => {} }, MediaRecorder: class {}, secure: true };
    expect(missingApi('screen', full)).toBeNull(); expect(missingApi('voice', full)).toBeNull();
    expect(missingApi('screen', { ...full, mediaDevices: { getUserMedia: () => {} } })).toMatch(/Screen capture is not available/);
    expect(missingApi('webcam', { ...full, mediaDevices: { getUserMedia: () => {} } })).toBeNull();
    expect(missingApi('webcam', { ...full, mediaDevices: null })).toMatch(/cannot reach the camera/);
    expect(missingApi('voice', { ...full, MediaRecorder: undefined })).toMatch(/MediaRecorder API is missing/);
    expect(missingApi('voice', { ...full, secure: false })).toMatch(/secure page/);
  });
  it('explains permission and device errors', () => {
    const err = (name: string) => Object.assign(new Error('x'), { name });
    expect(explainError(err('NotAllowedError'), 'voice')).toMatch(/Permission to use the microphone was denied/);
    expect(explainError(err('NotAllowedError'), 'screen')).toMatch(/cancelled or blocked/);
    expect(explainError(err('NotFoundError'), 'webcam')).toMatch(/No camera was found/);
    expect(explainError(err('NotReadableError'), 'webcam')).toMatch(/Another app may be using it/);
    expect(explainError(new Error('odd failure'), 'voice')).toBe('Recording could not start: odd failure');
  });
  it('lists devices, numbering them until the browser reveals their names', () => {
    const devs = [{ kind: 'audioinput', deviceId: 'default', label: 'Default' }, { kind: 'audioinput', deviceId: 'a1', label: 'USB Mic' }, { kind: 'audioinput', deviceId: 'a1', label: 'USB Mic' },
      { kind: 'audioinput', deviceId: 'a2', label: '' }, { kind: 'videoinput', deviceId: 'v1', label: '' }, { kind: 'audiooutput', deviceId: 'o1', label: 'Speakers' }];
    expect(deviceChoices(devs, 'audioinput')).toEqual([{ value: '', label: 'System default microphone' }, { value: 'a1', label: 'USB Mic' }, { value: 'a2', label: 'Microphone 2' }]);
    expect(deviceChoices(devs, 'videoinput')).toEqual([{ value: '', label: 'System default camera' }, { value: 'v1', label: 'Camera 1' }]);
    expect(deviceChoices([], 'videoinput')).toHaveLength(1);
  });
  it('places the webcam picture in a corner of the screen recording', () => {
    const br = pipRect(1920, 1080, 'br', 0.28, true);
    expect(br.w).toBe(br.h); expect(br.w).toBe(302); expect(br.x + br.w).toBe(1920 - 32); expect(br.y + br.h).toBe(1080 - 32);
    const tl = pipRect(1920, 1080, 'tl', 0.28, false, 4 / 3);
    expect([tl.x, tl.y]).toEqual([32, 32]); expect(tl.w / tl.h).toBeCloseTo(4 / 3, 1); expect(tl.w).toBeGreaterThan(br.w);
    expect(pipRect(1080, 1920, 'bl', 5, true).w).toBe(648);                                               // size is capped at 60% of the short side
    expect(coverSource(1280, 720, 300, 300)).toEqual({ sx: 280, sy: 0, sw: 720, sh: 720 });
    expect(coverSource(480, 640, 400, 200)).toEqual({ sx: 0, sy: 200, sw: 480, sh: 240 });
  });
  it('offers MP4 for video and MP3 for voice, converted by the backend', () => {
    const video = saveChoices('screen', 'video/webm;codecs=vp9,opus');
    expect(video[0]).toMatchObject({ value: 'original', ext: 'webm', backend: false }); expect(video.map((c) => c.value)).toEqual(['original', 'mp4', 'mp4-small', 'webm', 'gif']);
    const voice = saveChoices('voice', 'audio/mp4');
    expect(voice[0].ext).toBe('m4a'); expect(voice.filter((c) => !c.backend).map((c) => c.value)).toEqual(['original', 'wav']);
  });
  it('plans how a take is saved', () => {
    expect(savePlan('screen', 'original', 0, 10, 10)).toBeNull();                                           // nothing to do: download as recorded
    expect(savePlan('screen', 'mp4', 0, 10, 10)).toEqual({ op: 'video-convert', params: { format: 'mp4', codec: 'h264', audio_codec: 'aac', quality: 'high', preset: 'fast', audio_kbps: 160 } });
    expect(savePlan('webcam', 'mp4-small', 2, 7.5, 10)!.params).toMatchObject({ quality: 'low', start: 2, end: 7.5 });
    // A trimmed "As recorded" save is a stream copy, never an encode: no codec or quality settings are sent.
    expect(savePlan('screen', 'original', 1, 10, 10)).toEqual({ op: 'video-trim', params: { mode: 'fast', start: 1, end: 10 }, copy: true });
    expect(savePlan('webcam', 'original', 0, 6, 10)).toEqual({ op: 'video-trim', params: { mode: 'fast', start: 0, end: 6 }, copy: true });
    expect(savePlan('voice', 'original', 0.5, 5, 5)).toEqual({ op: 'extract-audio', params: { format: 'copy', track: 1, start: 0.5, end: 5 }, copy: true });
    // The re-encoded choices keep their exact trim.
    expect(savePlan('screen', 'webm', 1, 10, 10)).toMatchObject({ op: 'video-convert', params: { format: 'webm', codec: 'vp9', start: 1, end: 10 } });
    expect(savePlan('voice', 'opus', 0.5, 5, 5)).toEqual({ op: 'audio-convert', params: { format: 'opus', bitrate: 96, start: 0.5, end: 5 } });
    expect(savePlan('screen', 'gif', 1, 4, 10)).toEqual({ op: 'video-to-gif', params: { format: 'gif', fps: 12, width: 720, start: 1, duration: 3 } });
    expect(savePlan('voice', 'mp3', 0, 5, 5)).toEqual({ op: 'audio-convert', params: { format: 'mp3', bitrate: 192 } });
    expect(savePlan('voice', 'wav', 1, 4, 5)).toBeNull(); expect(savePlan('voice', 'original', 0, 5, 5)).toBeNull();
  });
  it('labels a trimmed save honestly: copied at a keyframe, or re-encoded and exact', () => {
    const full = saveChoices('screen', 'video/webm'), cut = saveChoices('screen', 'video/webm', true);
    expect(full[0]).toMatchObject({ value: 'original', backend: false }); expect(full[0].label).toMatch(/no conversion/);
    expect(cut.map((c) => c.value)).toEqual(full.map((c) => c.value));   // the same choices, so a remembered one still applies
    expect(cut[0]).toMatchObject({ value: 'original', backend: true });
    expect(cut[0].label).toMatch(/not re-encoded/); expect(cut[0].label).toMatch(/nearest keyframe/); expect(cut[0].label).not.toMatch(/no conversion/);
    expect(cut.find((c) => c.value === 'webm')!.label).toMatch(/re-encoded, exact trim/);
    expect(cut.find((c) => c.value === 'mp4')!.label).toMatch(/re-encoded, exact trim/);
    const voice = saveChoices('voice', 'audio/webm', true);
    expect(voice[0].label).toMatch(/not re-encoded/); expect(voice.find((c) => c.value === 'mp3')!.label).toMatch(/re-encoded, exact trim/);
    expect(saveNote('screen', 'original', false)).toMatch(/untouched/);
    expect(saveNote('screen', 'original', true)).toMatch(/without re-encoding.*keyframe at or before your start point/);
    expect(saveNote('screen', 'mp4', true)).toMatch(/re-encodes.*exact to the frame/);
    expect(saveNote('voice', 'original', true)).toMatch(/without re-encoding/);
    expect(saveNote('voice', 'wav', true)).toMatch(/on this device/);
    expect(JSON.stringify(tool.help)).toMatch(/begins at the keyframe at or before your start point/);
    expect(JSON.stringify(tool.help)).not.toMatch(/is re-encoded by the backend \(video as WebM/);
  });
  it('counts down', () => {
    expect(countdownSteps(3)).toEqual([3, 2, 1]); expect(countdownSteps(0)).toEqual([]); expect(countdownSteps(-2)).toEqual([]);
  });
});
