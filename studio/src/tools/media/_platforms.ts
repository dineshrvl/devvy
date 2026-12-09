/**
 * Video upload limits of social platforms, used by the Platform video checker (social-video.ts, _specs.ts).
 *
 * The one place these numbers live. Each comes from the platform's own help or developer pages, listed in
 * `sources` per platform; nothing is from third-party "spec guides". Where a platform does not publish a number,
 * it is left out rather than guessed, and `notes` says so. Platforms change these often: when updating, check every
 * source again, change AS_OF and keep the same rule shapes (the tests in specs.test.ts read this file).
 *
 * `level`: 'limit' means the platform refuses the upload, cuts it, or says it must; 'advice' is a recommendation
 * (the upload works, but may look worse or be cropped).
 */

export const AS_OF = '2026-12-09';

export interface Source { title: string; url: string }

export type Rule =
  | { kind: 'duration'; level: 'limit' | 'advice'; min?: number; max?: number; why?: string }
  | { kind: 'filesize'; level: 'limit' | 'advice'; min?: number; max?: number; why?: string }
  /** width / height. */
  | { kind: 'aspect'; level: 'limit' | 'advice'; min?: number; max?: number; label: string; why?: string }
  /**
   * `min` and each of `maxBoxes` are [width, height]. With `turn`, they hold for a portrait video turned the other way
   * too (LinkedIn's "256 x 144 to 4096 x 2304" applies to vertical videos as 144 x 256 to 2304 x 4096).
   */
  | { kind: 'resolution'; level: 'limit' | 'advice'; minShort?: number; maxShort?: number; min?: [number, number]; maxBoxes?: [number, number][]; turn?: boolean; why?: string }
  | { kind: 'fps'; level: 'limit' | 'advice'; min?: number; max?: number; why?: string }
  /** Overall bits per second. */
  | { kind: 'bitrate'; level: 'limit' | 'advice'; min?: number; max?: number; why?: string }
  /** YouTube's recommended video bitrate per resolution: [min height, standard rate, high frame rate] in bits per second. */
  | { kind: 'bitrate-table'; level: 'advice'; table: [number, number, number][]; why?: string }
  | { kind: 'container'; level: 'limit' | 'advice'; allow: string[]; why?: string }
  | { kind: 'vcodec'; level: 'limit' | 'advice'; allow?: string[]; deny?: string[]; why?: string }
  | { kind: 'acodec'; level: 'limit' | 'advice'; allow: string[]; why?: string };

export interface Platform {
  id: string; name: string;
  /** The size a fix reframes to when the shape or size is wrong. Left out: a fix keeps the shape. */
  canvas?: [number, number];
  rules: Rule[];
  notes: string[];
  sources: Source[];
}

const MB = 1024 * 1024, GB = 1024 * MB;

export const PLATFORMS: Platform[] = [
  {
    id: 'youtube', name: 'YouTube', canvas: [1920, 1080],
    rules: [
      { kind: 'duration', level: 'limit', max: 12 * 3600, why: 'Uploads are limited to 256 GB or 12 hours, whichever is less.' },
      { kind: 'duration', level: 'advice', max: 15 * 60, why: 'Unverified accounts can upload up to 15 minutes; verify the account for longer videos.' },
      { kind: 'filesize', level: 'limit', max: 256 * GB, why: 'Uploads are limited to 256 GB or 12 hours, whichever is less.' },
      { kind: 'container', level: 'advice', allow: ['mp4'], why: 'Recommended container: MP4.' },
      { kind: 'vcodec', level: 'advice', allow: ['h264'], why: 'Recommended video codec: H.264.' },
      { kind: 'acodec', level: 'advice', allow: ['aac', 'opus'], why: 'Recommended audio codec: AAC-LC or Opus.' },
      { kind: 'aspect', level: 'advice', min: 16 / 9, max: 16 / 9, label: '16:9', why: '16:9 is the standard; vertical and square videos are also accepted and the player adapts.' },
      { kind: 'bitrate-table', level: 'advice', why: 'YouTube\'s recommended SDR bitrate for this resolution.',
        table: [[2160, 35e6, 53e6], [1440, 16e6, 24e6], [1080, 8e6, 12e6], [720, 5e6, 7.5e6], [480, 2.5e6, 4e6], [360, 1e6, 1.5e6]] },
    ],
    notes: ['Encode at the frame rate the video was recorded at (24, 25, 30, 48, 50 and 60 are common).'],
    sources: [
      { title: 'YouTube Help: Upload videos longer than 15 minutes', url: 'https://support.google.com/youtube/answer/71673' },
      { title: 'YouTube Help: Recommended upload encoding settings', url: 'https://support.google.com/youtube/answer/1722171' },
    ],
  },
  {
    id: 'youtube-shorts', name: 'YouTube Shorts', canvas: [1080, 1920],
    rules: [
      { kind: 'duration', level: 'limit', max: 180, why: 'Shorts are up to 3 minutes long.' },
      { kind: 'aspect', level: 'advice', max: 1, label: 'vertical', why: 'Shorts are vertical videos.' },
      { kind: 'resolution', level: 'advice', maxShort: 1080, why: 'Shorts can be uploaded at up to 1080p.' },
    ],
    notes: [],
    sources: [{ title: 'YouTube Help: Get started creating YouTube Shorts', url: 'https://support.google.com/youtube/answer/10059070' }],
  },
  {
    id: 'instagram-reels', name: 'Instagram Reels', canvas: [1080, 1920],
    rules: [
      { kind: 'aspect', level: 'limit', min: 9 / 16, max: 1.91, label: '1.91:1 to 9:16', why: 'Reels can be uploaded with an aspect ratio between 1.91:1 and 9:16.' },
      { kind: 'fps', level: 'advice', min: 30, why: 'Reels should have a frame rate of at least 30 fps.' },
      { kind: 'resolution', level: 'advice', minShort: 720, why: 'Reels should have a resolution of at least 720 pixels.' },
    ],
    notes: ['Instagram\'s help center does not publish a maximum length or file size for reels, so neither is checked.'],
    sources: [{ title: 'Instagram Help: Reel size and aspect ratios', url: 'https://help.instagram.com/1038071743007909' }],
  },
  {
    id: 'instagram-feed', name: 'Instagram Feed', canvas: [1080, 1350],
    rules: [],
    notes: ['Instagram\'s help center does not publish current limits for videos in feed posts (videos are shared as reels), so nothing is checked here. Use Instagram Reels for the reel limits.'],
    sources: [{ title: 'Instagram Help: Reel size and aspect ratios', url: 'https://help.instagram.com/1038071743007909' }],
  },
  {
    id: 'instagram-stories', name: 'Instagram Stories', canvas: [1080, 1920],
    rules: [],
    notes: ['Instagram\'s help center does not publish video limits for stories, so nothing is checked here. Stories are shown full-screen and vertical; Fix reframes to 1080 x 1920.'],
    sources: [{ title: 'Instagram Help: Where your Instagram story appears', url: 'https://help.instagram.com/636136463228627' }],
  },
  {
    id: 'tiktok', name: 'TikTok', canvas: [1080, 1920],
    rules: [
      { kind: 'duration', level: 'limit', max: 60 * 60, why: 'Videos uploaded to TikTok can be up to 60 minutes long (videos recorded in the app up to 10 minutes).' },
    ],
    notes: ['TikTok\'s support pages do not publish a file size, shape or resolution for ordinary uploads, so those are not checked.'],
    sources: [{ title: 'TikTok Support: Camera tools', url: 'https://support.tiktok.com/en/using-tiktok/creating-videos/camera-tools' }],
  },
  {
    id: 'linkedin', name: 'LinkedIn',
    rules: [
      { kind: 'duration', level: 'limit', min: 3, max: 15 * 60, why: 'Videos must be 3 seconds (2 from the mobile app) to 15 minutes long.' },
      { kind: 'filesize', level: 'limit', min: 75 * 1024, max: 5 * GB, why: 'Files must be 75 KB to 5 GB.' },
      { kind: 'resolution', level: 'limit', min: [256, 144], maxBoxes: [[4096, 2304]], turn: true, why: 'Resolution must be 256 x 144 to 4096 x 2304.' },
      { kind: 'aspect', level: 'limit', min: 1 / 2.4, max: 2.4, label: '1:2.4 to 2.4:1', why: 'Aspect ratio must be 1:2.4 to 2.4:1.' },
      { kind: 'fps', level: 'limit', min: 10, max: 60, why: 'Frame rate must be 10 to 60 fps.' },
      { kind: 'bitrate', level: 'limit', min: 192_000, max: 30_000_000, why: 'Bitrate must be 192 kbps to 30 Mbps.' },
      { kind: 'container', level: 'limit', allow: ['mp4', 'mov', 'avi', 'webm', 'mkv', 'wmv', 'mpeg'], why: 'Supported formats include MP4, MOV, AVI, WebM, MKV, WMV and MPEG.' },
      { kind: 'vcodec', level: 'advice', deny: ['prores'], why: 'Some formats, for example ProRes, upload but do not process.' },
    ],
    notes: [],
    sources: [{ title: 'LinkedIn Help: Video specifications and troubleshooting', url: 'https://www.linkedin.com/help/linkedin/answer/a548372' }],
  },
  {
    id: 'x', name: 'X (Twitter)',
    rules: [
      { kind: 'duration', level: 'limit', max: 140, why: 'Without X Premium, videos can be up to 2 minutes 20 seconds.' },
      { kind: 'filesize', level: 'limit', max: 512 * MB, why: 'Without X Premium, files can be up to 512 MB.' },
      { kind: 'resolution', level: 'limit', min: [32, 32], maxBoxes: [[1920, 1200], [1200, 1900]], why: 'Resolution must be at least 32 x 32 and at most 1920 x 1200 (or 1200 x 1900).' },
      { kind: 'aspect', level: 'limit', min: 1 / 3, max: 3, label: '1:3 to 3:1', why: 'The aspect ratio must be between 1:3 and 3:1.' },
      { kind: 'fps', level: 'limit', max: 60, why: 'The frame rate must be 60 fps or less.' },
    ],
    notes: ['X Premium subscribers can upload longer and larger videos; these are the limits for everyone else.'],
    sources: [
      { title: 'X Help: How to share and watch videos on X', url: 'https://help.x.com/en/using-x/x-videos' },
      { title: 'X Developer Platform: Media best practices', url: 'https://docs.x.com/x-api/media/quickstart/best-practices' },
    ],
  },
  {
    id: 'facebook', name: 'Facebook Feed', canvas: [1440, 1800],
    rules: [
      { kind: 'duration', level: 'limit', min: 1, max: 241 * 60, why: 'Video length: 1 second to 241 minutes.' },
      { kind: 'filesize', level: 'limit', max: 4 * GB, why: 'Maximum file size: 4 GB.' },
      { kind: 'container', level: 'advice', allow: ['mp4', 'mov'], why: 'File type: MP4 or MOV.' },
      { kind: 'vcodec', level: 'advice', allow: ['h264'], why: 'H.264 compression.' },
      { kind: 'acodec', level: 'advice', allow: ['aac'], why: 'Stereo AAC audio at 128 kbps or more.' },
      { kind: 'aspect', level: 'advice', min: 4 / 5, max: 4 / 5, label: '4:5', why: 'Recommended ratio: 4:5.' },
      { kind: 'resolution', level: 'advice', min: [1440, 1800], why: 'Recommended resolution: 1440 x 1800.' },
    ],
    notes: ['Meta does not publish separate video limits for Facebook Reels and Stories on this page, so only the Feed is checked.'],
    sources: [{ title: 'Meta for Business: Facebook video requirements', url: 'https://www.facebook.com/business/m/one-sheeters/video-requirements' }],
  },
  {
    id: 'whatsapp-status', name: 'WhatsApp Status', canvas: [1080, 1920],
    rules: [
      { kind: 'duration', level: 'limit', max: 90, why: 'The maximum length for a status is 90 seconds; only the first 90 seconds of a longer video are shared.' },
      { kind: 'container', level: 'limit', allow: ['mp4', '3gp'], why: 'WhatsApp supports 3GP and MPEG-4 video.' },
    ],
    notes: [],
    sources: [{ title: 'WhatsApp Help: About status', url: 'https://faq.whatsapp.com/454876960047011' }],
  },
  {
    id: 'snapchat', name: 'Snapchat (web upload)', canvas: [1080, 1920],
    rules: [
      { kind: 'duration', level: 'limit', min: 5, max: 60, why: 'Videos uploaded from the web must be 5 to 60 seconds long.' },
      { kind: 'resolution', level: 'limit', min: [540, 960], turn: true, why: 'Videos uploaded from the web need at least 540 x 960.' },
      { kind: 'aspect', level: 'advice', min: 9 / 16, max: 9 / 16, label: '9:16', why: 'Snapchat content is 9:16; other shapes are cropped automatically.' },
    ],
    notes: [],
    sources: [{ title: 'Snapchat Support: How to post a Snap to My Story from the web', url: 'https://help.snapchat.com/hc/en-us/articles/7012310003348-How-to-Post-a-Snap-to-My-Story-from-the-Web' }],
  },
];

export const platformById = (id: string): Platform | undefined => PLATFORMS.find((p) => p.id === id);
