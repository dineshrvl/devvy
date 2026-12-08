import { inHost } from '~/platform/host';

/** Plain-language explanation for a getUserMedia failure. */
export function cameraError(err: unknown, inEditor = inHost()): { title: string; hint: string } {
  const name = (err as { name?: string })?.name ?? '';
  switch (name) {
    case 'NotAllowedError': case 'PermissionDeniedError': case 'SecurityError':
      if (inEditor) return { title: 'VS Code does not allow the camera', hint: 'Extensions cannot use the camera inside the editor. Take the photo with the Devvy desktop app or in a browser.' };
      return { title: 'Camera access was blocked', hint: 'Allow camera access for this app in the browser or system privacy settings, then press Start camera again.' };
    case 'NotFoundError': case 'DevicesNotFoundError': case 'OverconstrainedError':
      return { title: 'No camera was found', hint: 'Connect a camera, or check that it is switched on and not disabled in system settings.' };
    case 'NotReadableError': case 'TrackStartError': case 'AbortError':
      return { title: 'The camera is busy', hint: 'Another app may be using it. Close that app and try again.' };
    case 'Unsupported':
      return { title: 'Camera capture is not available here', hint: 'This environment does not expose a camera to the app. It needs a secure (https or desktop) context.' };
    default:
      return { title: 'The camera could not be started', hint: (err as Error)?.message || 'An unknown error occurred.' };
  }
}

export const shotName = (d: Date, ext: string) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `photo-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${ext}`;
};
