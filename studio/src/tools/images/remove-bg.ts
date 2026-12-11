import { defineTool } from '~/core/types';

export default defineTool({
  id: 'background-remover', name: 'Remove Background', category: 'images', icon: 'Eraser',
  description: 'Cut the subject out of a photo. Automatic mode runs a segmentation model on the backend (IS-Net by default, with U2-Net, people, anime and BiRefNet models to choose from, and alpha matting for hair); the model file is downloaded once on first use. The colour method runs on the device for plain backgrounds and is used when the backend is offline. Then keep it transparent, or put a colour, the blurred original or another picture behind.',
  keywords: ['transparent', 'cutout', 'background', 'remove bg', 'rembg', 'segmentation', 'ai', 'portrait', 'product photo', 'blur background'],
  help: {
    summary: 'Cut the subject out of a photo (a person, product, animal or object) and remove what is behind it. Then keep the background transparent, or replace it with a colour, a blurred copy of the original or another picture.',
    steps: [
      'Drop, choose or paste a photo. The cut-out starts at once.',
      'Leave Method on Automatic for ordinary photos. Choose Plain background only when the subject sits on an even, single-colour background.',
      'Check the edges with the slider. For hair or fur turn on Alpha matting; for stray specks turn on Clean up the mask; or try another model.',
      'Under New background choose transparent, a colour, the blurred original or another image. Changing this is instant and does not run the model again.',
      'Choose PNG or WebP to keep transparency, then download or copy.',
    ],
    notes: [
      'Automatic uses a segmentation model: a program trained to tell which pixels belong to the main subject, whatever is behind it. It runs on your Devvy backend, so the photo is uploaded to that backend and to nowhere else.',
      'The first time a model is used the backend downloads it (about 170 MB for the default, and from 43 MB to 930 MB for the others; the size of each is shown in the list). This happens once, can take a few minutes, and shows a progress bar. After that a photo takes a few seconds. The first photo after the backend starts is slower while the model loads.',
      'Models: General (IS-Net) is the default and suits most photos. The list also has an older general model (U2-Net), one trained on people only, a small fast one (Silueta), one for illustration and anime, and two BiRefNet models that keep finer detail such as hair but are larger and slower. If one model leaves gaps or keeps background, try another.',
      'Alpha matting works out soft, partly transparent edges for hair and fur. It is slower, and is calculated at up to 1024 px and then scaled to the photo. Its three sliders set which pixels are surely subject, which are surely background, and how wide the uncertain band between them is.',
      'Plain background runs on this device. It reads the colour at the four corners and removes everything connected to the edges that looks like it. Raise Tolerance until the background has gone and lower it if the subject is eaten into. It does not work on busy or gradient backgrounds, and it leaves enclosed patches of background (for example between an arm and the body).',
      'Device or backend: the model gives far better results on real photos and handles any background, but needs the backend, a one-off download and a few seconds per photo. The colour method is instant and private to this device, but only suits plain, evenly lit backgrounds and gives harder edges.',
      'Backend offline: Automatic cannot run, so the screen switches to the on-device colour method and says so in a warning with a Retry the backend button. The same happens if the backend is an older version without the image routes. Results then follow the limits of the colour method above.',
      'JPG is offered only when a new background is chosen, because JPG cannot store transparency. Trim empty edges crops a transparent result to the subject.',
      'No cut-out is perfect. Fine hair, glass, shadows and subjects coloured like their background are the usual trouble spots.',
    ],
  },
  usesBackendWhenAvailable: true,
  view: () => import('./_BackgroundView'),
  savesState: true,
  aliases: [{ id: 'remove-background', name: 'Remove background', keywords: ['transparent background', 'cutout', 'bg remover', 'remove.bg', 'replace background'] }],
});
