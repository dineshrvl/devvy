import { defineTool } from '~/core/types';

export default defineTool({
  id: 'meme-maker', name: 'Meme Maker', category: 'images', icon: 'Smile',
  description: 'Make a meme from your own picture or GIF: classic top and bottom text in an Impact-style font, or a caption above the picture, with as many draggable text boxes as you like. Animated GIFs stay animated.',
  keywords: ['meme', 'impact font', 'top text', 'bottom text', 'caption', 'gif meme', 'funny'],
  help: {
    summary: 'Puts text on a picture the way memes do: outlined capitals at the top and bottom, or a plain caption in a white bar above the picture. Add more text boxes and drag them anywhere. Works with your own photos, screenshots and animated GIFs, on this device.',
    steps: [
      'Upload a picture or a GIF, or start from one of the blank layouts.',
      'Choose Text on the picture (classic) or Caption above.',
      'Type the text. Click a text box on the preview or in the list to edit it, and drag it to move it. Add more boxes with Add.',
      'Set the font, size, outline, shadow and colour.',
      'Choose JPG, PNG or GIF and download, or copy the picture.',
    ],
    example: { input: 'cat.jpg, 1200 × 900 px, Text on the picture, "When the build passes" / "On the first try"', output: 'cat-meme.jpg, 1200 × 900 px with white outlined capitals at the top and bottom' },
    notes: [
      'The classic lettering uses Anton, a free font under the SIL Open Font License that looks like Impact. It is bundled with the app and downloaded the first time it is used, so memes look the same on every device.',
      'Long lines shrink to fit their box (to just under half the set size) before they wrap onto more lines.',
      'An animated GIF keeps its animation when saved as GIF: the text is drawn on every frame. Saving it as JPG or PNG keeps the first frame. GIF has 256 colours per frame, so photos can look slightly grainy.',
      'Blank layouts are drawn by the app with emoji from your device; no copyrighted meme pictures are included. Use your own pictures, or ones you have the right to use.',
      'Large pictures are reduced to 2000 px on the longest side. GIFs keep their size.',
      'Nothing is uploaded.',
    ],
  },
  view: () => import('./_MemeView'),
  savesState: true,
  aliases: [
    { id: 'meme-generator', name: 'Meme generator', keywords: ['impact', 'top text', 'bottom text', 'funny'] },
    { id: 'gif-meme-maker', name: 'GIF meme maker', keywords: ['animated meme', 'text on gif', 'caption gif'] },
    { id: 'caption-meme', name: 'Caption meme', keywords: ['caption above image', 'twitter meme', 'white bar caption'] },
  ],
});
