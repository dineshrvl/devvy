import { defineTool, type OptionSpec } from '~/core/types';
import { AS_OF, PLATFORMS } from './_platforms';

export const videoAccept = 'video/*,.mkv,.mov,.avi,.webm,.flv,.wmv,.m4v,.ts,.mts,.3gp';
export const UP = 'Sent to the Devvy backend on this machine and processed with ffmpeg. Progress and a Cancel button appear while it works.';

// ---------------------------------------------------------------- shared options

export const positionOpt: OptionSpec = { id: 'position', label: 'Position', kind: 'select', default: 'bottom-right', choices: [
  { value: 'top-left', label: 'Top left' }, { value: 'top', label: 'Top centre' }, { value: 'top-right', label: 'Top right' },
  { value: 'left', label: 'Middle left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Middle right' },
  { value: 'bottom-left', label: 'Bottom left' }, { value: 'bottom', label: 'Bottom centre' }, { value: 'bottom-right', label: 'Bottom right' }] };
export const fitOpt = (dflt: string): OptionSpec => ({ id: 'fit', label: 'Fit', kind: 'select', default: dflt, choices: [
  { value: 'pad', label: 'Add bars (letterbox)' }, { value: 'blur', label: 'Blurred copy behind' }, { value: 'crop', label: 'Fill and crop the edges' }],
  help: 'How a picture of another shape is fitted: bars keep the whole picture, a blurred copy fills the bars with the video itself, crop fills the frame and cuts the edges off.' });
export const colourOpt: OptionSpec = { id: 'colour', label: 'Bar colour', kind: 'color', default: '#000000', showIf: (o) => o.fit === 'pad' };
export const CANVAS_CHOICES = [
  { value: '1080x1920', label: '9:16 vertical (1080 x 1920)' }, { value: '1080x1080', label: '1:1 square (1080 x 1080)' },
  { value: '1080x1350', label: '4:5 portrait (1080 x 1350)' }, { value: '1920x1080', label: '16:9 wide (1920 x 1080)' },
  { value: '1280x720', label: '16:9 wide (1280 x 720)' }, { value: '720x1280', label: '9:16 vertical (720 x 1280)' }, { value: '3840x2160', label: '16:9 4K (3840 x 2160)' },
];
export const platformChoices = PLATFORMS.map((p) => ({ value: p.id, label: p.name }));

// ---------------------------------------------------------------- the screen

export default defineTool({
  id: 'social-video', name: 'Social Video', category: 'media', icon: 'Stamp',
  description: 'Get a video ready to post: add a logo or text watermark (to many videos at once), join clips into one video, reframe to 9:16, 1:1 or 4:5 with bars or a blurred background, and check a video against the published upload limits of YouTube, Shorts, Instagram, TikTok, LinkedIn, X, Facebook, WhatsApp Status and Snapchat, with a one-click fix. Edits run with ffmpeg on the Devvy backend on this machine.',
  keywords: ['watermark', 'logo', 'join', 'merge', 'concatenate', 'reframe', 'reels', 'shorts', 'tiktok', 'instagram', 'linkedin', 'twitter', 'upload limits', 'video specs', 'social media'],
  help: { summary: 'Everyday edits before posting a video: brand it with a watermark, put clips together, change its shape for vertical or square feeds, and find out before uploading whether a platform will take it.',
    notes: ['Watermark, Join, Reframe and Fix upload the video to the Devvy backend on this machine, which runs ffmpeg; nothing goes to any other server. Check for a platform reads the video on this device when it can, and asks the backend\'s ffprobe for formats this device cannot read.',
      `The platform limits are as of ${AS_OF}, taken from each platform's own help pages; the Sources tab of a check links them. Where a platform does not publish a number it is not checked.`] },
  modes: [
    { id: 'video-watermark', name: 'Watermark', runsOn: 'backend', description: 'Put a logo or a line of text on a video: nine positions with a margin and fine offsets, opacity, size relative to the width, optional fade in and out. Add several videos to watermark them all the same way.',
      keywords: ['watermark video', 'add logo to video', 'logo overlay', 'brand video', 'text overlay', 'copyright', 'batch watermark'],
      inputs: [
        { id: 'files', kind: 'file', label: 'Videos', accept: videoAccept, multiple: true, hint: `One or more videos; each gets the same watermark. ${UP}` },
        { id: 'logo', kind: 'file', label: 'Logo image', accept: 'image/png,image/webp,image/jpeg,image/*', hint: 'For an image watermark. A PNG with a transparent background looks best.' },
      ],
      options: [
        { id: 'kind', label: 'Watermark', kind: 'select', default: 'image', choices: [{ value: 'image', label: 'Logo image' }, { value: 'text', label: 'Text' }] },
        { id: 'text', label: 'Text', kind: 'text', default: '', placeholder: '© Your name', showIf: (o) => o.kind === 'text' },
        positionOpt,
        { id: 'margin', label: 'Margin', kind: 'range', default: 3, min: 0, max: 20, step: 0.5, unit: '%', help: 'Gap from the edge, as a share of the shorter side, so it looks the same on vertical and wide videos. Not used for a centred mark.' },
        { id: 'offset_x', label: 'Move right', kind: 'number', default: 0, min: -50, max: 50, step: 0.5, unit: '%', help: 'Fine adjustment, as a share of the width. Negative moves left.' },
        { id: 'offset_y', label: 'Move down', kind: 'number', default: 0, min: -50, max: 50, step: 0.5, unit: '%', help: 'Fine adjustment, as a share of the height. Negative moves up.' },
        { id: 'scale', label: 'Logo width', kind: 'range', default: 15, min: 2, max: 60, step: 1, unit: '% of the video', showIf: (o) => o.kind !== 'text', help: 'The logo keeps its shape. The same setting gives the same look on 720p and 4K.' },
        { id: 'text_size', label: 'Text size', kind: 'range', default: 5, min: 2, max: 20, step: 0.5, unit: '% of the height', showIf: (o) => o.kind === 'text' },
        { id: 'colour_text', label: 'Text colour', kind: 'color', default: '#ffffff', showIf: (o) => o.kind === 'text' },
        { id: 'shadow', label: 'Shadow behind the text', kind: 'toggle', default: true, showIf: (o) => o.kind === 'text' },
        { id: 'box', label: 'Dark box behind the text', kind: 'toggle', default: false, showIf: (o) => o.kind === 'text' },
        { id: 'opacity', label: 'Opacity', kind: 'range', default: 80, min: 5, max: 100, step: 5, unit: '%' },
        { id: 'fade_in', label: 'Fade in', kind: 'number', default: 0, min: 0, max: 10, step: 0.5, unit: 's' },
        { id: 'fade_out', label: 'Fade out', kind: 'number', default: 0, min: 0, max: 10, step: 0.5, unit: 's', help: 'Fades the watermark out over the last seconds of the video.' },
      ],
      help: { steps: ['Add one or more videos.', 'Choose Logo image and add a PNG, or choose Text and type it.', 'Pick a position, then set the margin, size and opacity.', 'Press Run. Several videos give a list of files to download.'],
        notes: ['The video is re-encoded (H.264 and AAC in MP4 and MOV, VP9 and Opus in WebM) because the watermark becomes part of the picture. The file type is kept for MP4, MOV, MKV and WebM; others become MP4.', 'Text is drawn by ffmpeg with the default sans-serif font of the machine the backend runs on.', `${UP}`] },
      run: async (ctx) => (await import('./_socialVideoRun')).runWatermark(ctx) },
    { id: 'video-join', name: 'Join videos', runsOn: 'backend', description: 'Put clips one after another into one video, in the order listed. Clips that match (same codec, size, frame rate and sound) are joined by copying, with no quality loss; mixed clips are re-encoded to one size and frame rate, with bars, a blurred background or a crop. Optional crossfade.',
      keywords: ['merge videos', 'join mp4', 'combine videos', 'concatenate video', 'video joiner', 'video merger', 'intro outro', 'crossfade', 'stitch clips'],
      inputs: [{ id: 'files', kind: 'file', label: 'Videos, in order', accept: videoAccept, multiple: true, hint: `Two or more clips, joined in the order shown. Put an intro first and an outro last. ${UP}` }],
      options: [
        { id: 'mode', label: 'Method', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic (copy when the clips match)' }, { value: 'copy', label: 'Copy only, never re-encode' }, { value: 'encode', label: 'Always re-encode' }],
          help: 'Copying is instant and lossless but needs every clip to have the same codec, size, frame rate and sound format. Automatic says why it re-encoded.' },
        { id: 'size', label: 'Size', kind: 'select', default: 'first', showIf: (o) => o.mode !== 'copy', choices: [{ value: 'first', label: 'Same as the first clip' }, ...CANVAS_CHOICES], help: 'Used when re-encoding.' },
        { ...fitOpt('pad'), showIf: (o) => o.mode !== 'copy' },
        { ...colourOpt, showIf: (o) => o.mode !== 'copy' && o.fit === 'pad' },
        { id: 'fps', label: 'Frame rate', kind: 'select', default: '0', showIf: (o) => o.mode !== 'copy', choices: [{ value: '0', label: 'Same as the first clip' }, { value: '24', label: '24 fps' }, { value: '25', label: '25 fps' }, { value: '30', label: '30 fps' }, { value: '60', label: '60 fps' }] },
        { id: 'crossfade', label: 'Crossfade', kind: 'range', default: 0, min: 0, max: 3, step: 0.25, unit: 's', showIf: (o) => o.mode !== 'copy', help: 'Blends picture and sound between clips. Needs re-encoding, and shortens the result by this much at each join.' },
      ],
      help: { steps: ['Add the clips in the order they should play.', 'Leave Method on Automatic.', 'If the clips differ, pick the size, how to fit other shapes and the frame rate.', 'Press Run.'],
        notes: ['A clip without sound gets silence, so the sound stays in step.', 'Re-encoding writes MP4 with H.264 and AAC. Copying keeps the first clip\'s file type.', `Up to 50 clips. ${UP}`] },
      run: async (ctx) => (await import('./_socialVideoRun')).runJoin(ctx) },
    { id: 'video-reframe', name: 'Reframe', runsOn: 'backend', description: 'Change a video\'s shape to 9:16, 1:1, 4:5 or 16:9 without losing any of the picture: bars in a colour, or a blurred copy of the video behind it. Or fill and crop.',
      keywords: ['reframe video', 'vertical video', '9:16', 'square video', '4:5', 'blur background', 'letterbox', 'pillarbox', 'fit to reels'],
      inputs: [{ id: 'file', kind: 'file', label: 'Video file', accept: videoAccept, hint: UP }],
      options: [
        { id: 'canvas', label: 'Shape', kind: 'select', default: '1080x1920', choices: CANVAS_CHOICES },
        fitOpt('blur'), colourOpt,
      ],
      help: { notes: ['Video Trim & Crop crops only; this keeps the whole frame.', 'The result is MP4 with H.264 and AAC.', UP] },
      run: async (ctx) => (await import('./_socialVideoRun')).runReframe(ctx) },
    { id: 'platform-check', name: 'Check for a platform', usesBackendWhenAvailable: true, live: false,
      description: 'Check a video against the published upload limits of social platforms: length, file size, shape, resolution, frame rate, bitrate, file type and codecs. Shows what is off and what a fix would change.',
      keywords: ['reels size', 'shorts requirements', 'tiktok video size', 'instagram video size', 'youtube upload limits', 'linkedin video specs', 'twitter video limits', 'x video length', 'whatsapp status length', 'video spec checker', 'upload rejected'],
      inputs: [{ id: 'file', kind: 'file', label: 'Video file', accept: videoAccept, hint: 'Read on this device when it can (MP4, MOV, MKV, WebM); other formats are read by the Devvy backend\'s ffprobe.' }],
      options: [{ id: 'platform', label: 'Platform', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'All platforms (summary)' }, ...platformChoices] }],
      help: { steps: ['Drop a video.', 'Leave All platforms for a summary table, or pick one platform for every check with the reason.', 'To fix it, switch to Fix for a platform.'],
        notes: ['Limit means the platform refuses or cuts a video outside it; Recommended means it uploads but may look worse or be cropped.', `Limits as of ${AS_OF}, from each platform's own help pages, listed on the Sources tab. Where a platform does not publish a number (for example TikTok's file size), it is not checked.`, 'Bitrate is the overall rate of the file (picture and sound).'] },
      run: async (ctx) => (await import('./_socialVideoRun')).runCheck(ctx) },
    { id: 'platform-fix', name: 'Fix for a platform', runsOn: 'backend',
      description: 'One click to make a video fit a platform: reframe to its shape (bars, blur or crop), cut it to the longest allowed length, cap the frame rate, compress to the size limit, and save as MP4 (H.264 and AAC). Checks the result again.',
      keywords: ['make video fit instagram', 'resize for reels', 'resize for tiktok', 'fix video for upload', 'shorts 9:16', 'compress for x'],
      inputs: [{ id: 'file', kind: 'file', label: 'Video file', accept: videoAccept, hint: UP }],
      options: [{ id: 'platform', label: 'Platform', kind: 'select', default: 'instagram-reels', choices: platformChoices }, fitOpt('blur'), colourOpt],
      help: { notes: ['Length is cut from the end. A video shorter than a platform\'s minimum cannot be made longer; join another clip to it.', 'When nothing is off, nothing is encoded.', UP] },
      run: async (ctx) => (await import('./_socialVideoRun')).runFix(ctx) },
  ],
});
