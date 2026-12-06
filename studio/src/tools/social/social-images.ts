import { defineTool } from '~/core/types';

export default defineTool({
  id: 'social-images', name: 'Social Images', category: 'social', icon: 'GalleryHorizontalEnd',
  description: 'Compose post images, banners, thumbnails and profile pictures from templates with draggable text, shape and sticker layers, text effects and undo, at the exact size each platform expects. Or resize one image for all of them.',
  keywords: ['social media image', 'banner', 'cover', 'thumbnail', 'post image', 'og image'],
  help: {
    summary: 'Makes images for social media at the exact pixel size each platform expects. Compose builds an image from a template with your own text, shapes, stickers, photo and logo. "Resize for every platform" takes one finished image and crops or fits it to many sizes at once.',
    steps: [
      'In Compose, choose a size. There are sizes for an Instagram post and story, a LinkedIn post and profile banner, an X post and header, a YouTube thumbnail and channel banner, a profile picture, and a general link preview, among others.',
      'Pick a template, then set the background: a colour, a gradient or your own photo.',
      'Add text, shapes or stickers. Click a layer to edit it, and drag it on the preview to move it.',
      'Keep important content inside the blue safe-area guide and away from the red areas, which the platform covers with its own buttons or a profile photo.',
      'Press Download, and choose PNG, JPG or WebP.',
      'To resize an existing image instead, switch to "Resize for every platform", choose the image, tick the sizes you want and download them one at a time or together as a ZIP.',
    ],
    notes: [
      'Profile picture maker: choose the Profile picture size. A circle preview shows how the round crop most platforms apply will look, and the Initials template starts you with letters on a colour.',
      'Resizing: "Fill and crop" fills the whole frame and trims what does not fit, and the position sliders choose which part is kept. "Fit inside" shows the whole image and fills the leftover space with a colour or, for PNG and WebP, leaves it transparent.',
      'Guides and the circle preview are aids only and are never part of the exported image.',
      'Dragged layers snap to the centre. Hold Alt to turn snapping off, or Shift to move along one axis. Arrow keys nudge the selected layer and Delete removes it. Ctrl or ⌘ with Z undoes, and with Shift redoes.',
      'Your design is saved on this device and comes back next time, but the background photo and logo are not saved and need choosing again.',
      'Fonts are ones already on this device, so the same design can look a little different when made on another computer.',
      'Sizes and safe areas follow each platform\'s published guidance as checked in December 2026. Platforms change them from time to time. Custom size takes any size from 16 to 8000 px.',
      'Everything is drawn on this device. Images are not uploaded.',
    ],
  },
  view: () => import('./_SocialImagesView'),
  aliases: [
    { id: 'social-image-maker', name: 'Social image maker', keywords: ['post image', 'link preview', 'og image', 'headline image'] },
    { id: 'social-image-resizer', name: 'Social image resizer', keywords: ['resize for social', 'crop for instagram', 'all sizes'] },
    { id: 'instagram-post-image', name: 'Instagram post image', keywords: ['1080x1080', 'square post'] },
    { id: 'instagram-story-image', name: 'Instagram story image', keywords: ['1080x1920', 'reel cover', 'story'] },
    { id: 'linkedin-post-image', name: 'LinkedIn post image', keywords: ['1200x627'] },
    { id: 'linkedin-banner-image', name: 'LinkedIn banner image', keywords: ['1584x396', 'linkedin cover', 'profile background'] },
    { id: 'x-post-image', name: 'X post image', keywords: ['twitter post', 'tweet image', '1600x900'] },
    { id: 'x-header-image', name: 'X header image', keywords: ['twitter header', 'twitter banner', '1500x500'] },
    { id: 'youtube-thumbnail-image', name: 'YouTube thumbnail', keywords: ['1280x720', 'video thumbnail'] },
    { id: 'youtube-banner-image', name: 'YouTube banner', keywords: ['channel art', '2560x1440'] },
    { id: 'profile-picture-maker', name: 'Profile picture maker', keywords: ['avatar', 'pfp', 'circle crop', 'initials'] },
  ],
});
