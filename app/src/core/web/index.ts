/** The web implementation of Core (TypeScript: IndexedDB, Web Audio, Web MIDI). Screens must not import from here. */
import type { Core } from '../types';
import { audioApi } from './audio';
import { chartIndexApi } from './chartIndex';
import { devicesApi } from './devices';
import { libraryApi } from './library';
import { onlineApi, startOnline } from './online';
import { playerApi } from './player';
import { previewApi } from './preview';
import { recorderApi } from './recorder';
import { startSession } from './session';
import { settingsApi } from './settings';
import { storeApi } from './storeCatalogue';

export const webCore: Core = {
  library: { ...libraryApi, ...chartIndexApi },
  preview: previewApi,
  session: { start: startSession },
  devices: devicesApi,
  audio: audioApi,
  player: playerApi,
  settings: settingsApi,
  online: onlineApi,
  recorder: recorderApi,
  store: storeApi,
};

if (typeof window !== 'undefined') startOnline();
