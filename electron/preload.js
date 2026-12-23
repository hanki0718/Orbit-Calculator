'use strict';

const { contextBridge } = require('electron');

// The renderer does all math in its own bundle. Expose only harmless version
// info so the page does not need any Node access.
contextBridge.exposeInMainWorld('orbitDesktop', Object.freeze({
  platform: process.platform,
  versions: Object.freeze({
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  }),
}));
