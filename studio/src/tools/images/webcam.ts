import { defineTool } from '~/core/types';

export default defineTool({
  id: 'webcam-camera', name: 'Webcam Photo', category: 'images', icon: 'Camera',
  description: 'Take photos with the camera of this device and download them. The video never leaves the device.',
  keywords: ['camera', 'webcam', 'selfie', 'capture', 'photo booth'],
  help: {
    summary: 'Take still photos with the camera of this device and save them as files. Use it for a quick profile photo, a picture of a document or object, or to test that a camera works.',
    steps: [
      'Press Start camera and allow camera access when the browser or system asks.',
      'If there is more than one camera, pick one under Camera.',
      'Press Take photo. Set the timer to 3 or 10 seconds first if you need time to get into position.',
      'Click a photo in the list to view it, then download or copy it.',
    ],
    notes: [
      'Photos are kept only in memory. They are lost when you close this tool, so download the ones you want.',
      'With Mirror like a selfie on, the preview and the saved photo are both flipped, like a mirror. Turn it off when photographing text or anything that must read the right way round.',
      'The camera is asked for up to 1920 x 1080 px. The actual size depends on the camera and is shown above the preview.',
      'JPG gives smaller files; PNG is lossless and larger.',
      'Only pictures are captured: no video is recorded and the microphone is not used. To record video, use the Recorders screen under Audio & Video.',
      'The camera is released when you press Stop camera or close the tool.',
      'If access was blocked, allow the camera for this app in the browser or system privacy settings and press Try again. If the camera is busy, close other apps that use it.',
      'Nothing is uploaded. The video and the photos stay on this device.',
    ],
  },
  view: () => import('./_WebcamView'),
  aliases: [{ id: 'webcam-photo', name: 'Webcam photo', keywords: ['take photo', 'camera capture', 'selfie'] }],
});
