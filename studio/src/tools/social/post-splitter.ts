import { defineTool, type OptionSpec } from '~/core/types';

const input = [{ id: 'file', kind: 'file' as const, accept: 'image/*', label: 'Picture', hint: 'A large picture gives sharp tiles: at least 3240 px wide for a grid of three.' }];
const shared: OptionSpec[] = [
  { id: 'posX', label: 'Keep horizontally', kind: 'range', min: 0, max: 100, default: 50, unit: '%', help: 'When the picture has to be cropped: 0 keeps the left edge, 100 the right.' },
  { id: 'posY', label: 'Keep vertically', kind: 'range', min: 0, max: 100, default: 50, unit: '%', help: '0 keeps the top, 100 the bottom.' },
  { id: 'format', label: 'Format', kind: 'select', default: 'jpg', choices: [{ value: 'jpg', label: 'JPG' }, { value: 'png', label: 'PNG' }] },
  { id: 'quality', label: 'JPG quality', kind: 'range', min: 60, max: 100, default: 92, unit: '%', showIf: (o) => o.format !== 'png' },
];
const shape = (def: string): OptionSpec => ({ id: 'shape', label: 'Post shape', kind: 'select', default: def, choices: [
  { value: '3:4', label: 'Portrait 3:4, 1080 × 1440' }, { value: '4:5', label: 'Portrait 4:5, 1080 × 1350' }, { value: '1:1', label: 'Square, 1080 × 1080' }] });

export default defineTool({
  id: 'post-splitter', name: 'Grid and Carousel Splitter', category: 'social', icon: 'Grid3x3',
  description: 'Split one picture into an Instagram profile grid (3 × 1 to 3 × 4) or a seamless swipe carousel, with a preview of the profile and files numbered in posting order.',
  keywords: ['instagram', 'grid', 'carousel', 'panorama', 'split', 'tiles', 'puzzle feed'],
  modes: [
    { id: 'instagram-grid-maker', name: 'Profile grid',
      description: 'Cut a picture into 3, 6, 9 or 12 posts that form one big picture on your profile.',
      keywords: ['instagram grid', 'grid maker', 'puzzle feed', 'giant square', 'profile grid', '3x3 grid', 'split image for instagram'],
      help: {
        summary: 'Cuts one picture into tiles that, posted one after another, form a single large picture on an Instagram profile. A preview shows how the profile will look, and the files are numbered in the order to post them.',
        steps: [
          'Choose a large picture.',
          'Choose the number of rows (three tiles per row) and the post shape.',
          'Move the crop with the Keep sliders if the picture does not have the grid\'s shape.',
          'Check the profile preview, then download the tiles as a ZIP.',
          'Post the files in name order, starting with 01, without other posts in between.',
        ],
        example: { input: 'sunset.jpg, 4000 × 3000 px, 3 rows, Portrait 3:4', output: '9 tiles of 1080 × 1440 px, sunset-01-of-09-row3-col3.jpg (post first) to sunset-09-of-09-row1-col1.jpg (post last)' },
        notes: [
          'Instagram shows the newest post at the top left, so the bottom-right tile is posted first and the top-left tile last.',
          'Since 2025 the profile grid shows every post as a 3:4 portrait crop. Portrait 3:4 tiles appear whole, so the big picture has no gaps. With 4:5 or square tiles the grid hides a strip at the left and right of each tile; the preview shows exactly what is hidden, and opening a post shows the whole tile.',
          'The grid fills from the bottom right as you post, and every later post shifts it by one place. Post all tiles in one go.',
          'The picture is cropped to the grid\'s shape, not stretched. A picture smaller than the grid is enlarged and can look soft.',
          'Everything runs on this device.',
        ],
      },
      inputs: input,
      options: [
        { id: 'rows', label: 'Rows of three', kind: 'select', default: '3', choices: [{ value: '1', label: '1 row (3 posts)' }, { value: '2', label: '2 rows (6 posts)' }, { value: '3', label: '3 rows (9 posts)' }, { value: '4', label: '4 rows (12 posts)' }] },
        shape('3:4'), ...shared,
      ],
      run: async (ctx) => (await import('./_splitRun')).runGrid(ctx) },
    { id: 'carousel-splitter', name: 'Seamless carousel',
      description: 'Cut a wide picture or panorama into carousel slides that join up as you swipe.',
      keywords: ['panorama', 'seamless carousel', 'swipe', 'instagram carousel', 'split panorama', 'linkedin carousel'],
      help: {
        summary: 'Cuts a wide picture into slides for one carousel post, so swiping moves along the picture without a break. Slides come out at Instagram\'s sizes and are numbered left to right.',
        steps: [
          'Choose a wide picture or panorama.',
          'Choose the slide shape and the number of slides, or leave it on Auto.',
          'Check the preview: the dashed lines are the cuts.',
          'Download the slides and add them to one post in name order.',
        ],
        example: { input: 'beach.jpg, 6000 × 2000 px, Portrait 4:5, Auto', output: '4 slides of 1080 × 1350 px, beach-01-of-04.jpg to beach-04-of-04.jpg' },
        notes: [
          'Auto picks the number of slides that fits the picture\'s shape best, from 2 to 20 (Instagram\'s limit). Fewer slides crop the sides; more slides crop the top and bottom.',
          'Every slide in a carousel has the shape of the first one, so all slides here have the same size.',
          'Keep faces and text away from the cut lines.',
          'The slides also work for LinkedIn and Facebook carousels.',
          'Everything runs on this device.',
        ],
      },
      inputs: input,
      options: [
        shape('4:5'),
        { id: 'slides', label: 'Slides', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Auto (fit the picture)' }, ...Array.from({ length: 19 }, (_, i) => ({ value: String(i + 2), label: `${i + 2} slides` }))] },
        ...shared,
      ],
      run: async (ctx) => (await import('./_splitRun')).runCarousel(ctx) },
  ],
  aliases: [
    { id: 'instagram-grid', name: 'Instagram grid maker', mode: 'instagram-grid-maker', nameOnly: true, keywords: ['grid post', 'split into 9', 'giant square'] },
    { id: 'panorama-carousel', name: 'Panorama carousel', mode: 'carousel-splitter', nameOnly: true, keywords: ['swipeable panorama', 'seamless swipe'] },
  ],
});
