import { defineTool } from '~/core/types';
import { isMobileEdition } from '~/platform/surface';

// Start the automatic sync timer shortly after the app loads (this module is part of the tool
// registry, which is read at start-up). It does nothing until a document has been linked. Not on a
// phone: linked documents sync through the engine, which phones do not have.
if (typeof window !== 'undefined' && import.meta.env?.MODE !== 'test' && !isMobileEdition()) {
  setTimeout(() => { void import('~/connect/autosync').then((m) => m.bootAutoSync()).catch(() => undefined); }, 4000);
}

export default defineTool({
  id: 'cloud-files', name: 'Cloud Files', category: 'office', icon: 'Cloud',
  description: 'Browse Google Drive, OneDrive, SharePoint and Dropbox accounts you have connected: upload, download (Google Docs, Sheets and Slides as Office or PDF files), rename, delete to the bin, make folders and copy share links.',
  keywords: ['google drive', 'onedrive', 'sharepoint', 'dropbox', 'cloud', 'upload', 'download', 'share link', 'connect account'],
  view: () => import('./_CloudFilesView'),
  savesState: true,
  needsBackend: true,
  aliases: [
    { id: 'google-drive-files', name: 'Google Drive files', keywords: ['gdrive'] },
    { id: 'onedrive-files', name: 'OneDrive and SharePoint files', keywords: ['excel online', 'microsoft 365'] },
    { id: 'dropbox-files', name: 'Dropbox files' },
    { id: 'cloud-connections', name: 'Cloud connections', keywords: ['connect google', 'connect microsoft', 'connect dropbox', 'oauth', 'accounts'] },
  ],
  help: {
    summary: 'A file manager for the cloud accounts you connect to Devvy Studio. Use it to move files between this computer and Google Drive, OneDrive, SharePoint or Dropbox, and to rename, delete and share them. Other document tools use the same connections for "Open from cloud" and "Save to cloud".',
    steps: [
      'Press Connections and connect an account. Your browser opens the provider\'s own sign-in page; approve the request there and return to the app.',
      'Pick the account on the left and open folders by double-clicking. Search looks through the whole account. Paste a link to a file to jump straight to it.',
      'For a Google account, press "Pick from Google Drive" to choose which existing files the app may open. It can only see files you picked this way or that it created.',
      'Select a file and use the buttons above the list: Download, Rename, Copy link, Public link, Delete. Upload and New folder act on the folder you are in.',
      'For a Google Doc, Sheet or Slides file, choose the format next to Download (for example .docx, .xlsx, .pptx or .pdf).',
    ],
    notes: [
      'This screen needs the Devvy backend, which talks to the providers. The app never sees your password: you sign in on the provider\'s page and the sign-in is kept encrypted on this device.',
      'If a provider shows "Not set up", it has no OAuth client ID yet. Connections shows exactly which setting is missing and how to register your own app with the provider.',
      'Google uses per-file access by default (the drive.file permission), so the list for a Google account shows only files picked with the app or created by it. Wider access can be turned on with your own client ID.',
      'Delete moves the file to the provider\'s bin (Dropbox: deleted files), where it can be restored. Nothing is removed permanently from here.',
      '"Copy link" copies the file\'s normal web address and does not change who can see it. "Public link" makes a link that anyone who has it can view, and asks first. On Dropbox, public links need the wider access option.',
      'Uploading a file whose name is already taken never replaces the existing file: the provider stores it under a numbered name.',
      'Google limits converted downloads (Docs, Sheets, Slides as Office or PDF files) to 10 MB.',
      'SharePoint sites appear for a Microsoft account only when the SharePoint option is turned on in Connections, which usually needs an administrator\'s approval.',
    ],
  },
});
