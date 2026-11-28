/**
 * The single place that lists every screen. Add a screen here and nowhere else.
 *
 * chrome:  'shell'    top bar + footer around the screen
 *          'settings' shell plus the settings sub-navigation on the left
 *          'bare'     full-bleed, no chrome (the play screen, the design showcase)
 * back:    where Back and Escape go from this screen, or null for none. Explicit rather than history-based, so a deep link
 *          still has a sensible way out.
 */
import type { ComponentType } from 'react';
import { DesignPage } from './design/DesignPage';
import { decodeParam } from './shell/hashRouter';
import MenuScreen from './screens/S01Menu';
import SongsScreen from './screens/S02SongList';
import SetupScreen from './screens/S04SongSetup';
import PartsScreen from './screens/S05Parts';
import SplitScreen from './screens/S06Split';
import PlayScreen from './screens/S07Play';
import ResultsScreen from './screens/S11Results';
import FreePlayScreen from './screens/S12FreePlay';
import RecorderScreen from './screens/S13Recorder';
import DevicesScreen from './screens/S14Devices';
import SongSourcesScreen from './screens/S15SongSources';
import SoundScreen from './screens/S16Sound';
import GeneralScreen from './screens/S17General';
import StoreScreen from './screens/S19Store';
import CalibrateScreen from './screens/S20Calibrate';
import LeaderboardScreen from './screens/S21Leaderboard';
import ProfileScreen from './screens/S22Profile';
import DailyScreen from './screens/S23Daily';
import AccountScreen from './screens/S24Account';
import AuthCallbackScreen from './screens/AuthCallback';
import LandingPage from './screens/LandingPage';
import NotFoundScreen from './screens/NotFound';
import { PrivacyScreen, TermsScreen } from './screens/LegalPage';

export type Chrome = 'shell' | 'settings' | 'bare';

export interface RouteDef {
  id: string;
  /** One or more wouter patterns that show this screen. */
  paths: string[];
  title: string;
  chrome: Chrome;
  back: ((params: Record<string, string | undefined>) => string) | null;
  Screen: ComponentType;
}

const to = (path: string) => () => path;
const enc = (id: string | undefined) => encodeURIComponent(decodeParam(id));

export const routes: RouteDef[] = [
  { id: 'S01', paths: ['/'], title: 'Year-3.14', chrome: 'shell', back: null, Screen: MenuScreen },
  { id: 'S02', paths: ['/songs', '/songs/:groupId'], title: 'Songs', chrome: 'shell', back: to('/'), Screen: SongsScreen },
  { id: 'S04', paths: ['/song/:songId/setup'], title: 'Song setup', chrome: 'shell', back: to('/songs'), Screen: SetupScreen },
  { id: 'S05', paths: ['/song/:songId/parts'], title: 'Hands, colours and instruments', chrome: 'shell', back: (p) => `/song/${enc(p.songId)}/setup`, Screen: PartsScreen },
  { id: 'S06', paths: ['/song/:songId/parts/:index/split'], title: 'Hand splitter', chrome: 'shell', back: (p) => `/song/${enc(p.songId)}/parts`, Screen: SplitScreen },
  { id: 'S07', paths: ['/play/:songId'], title: 'Play', chrome: 'bare', back: null, Screen: PlayScreen },
  { id: 'S11', paths: ['/results/:sessionId'], title: 'Results', chrome: 'shell', back: to('/songs'), Screen: ResultsScreen },
  { id: 'S12', paths: ['/free-play'], title: 'Free play', chrome: 'shell', back: to('/'), Screen: FreePlayScreen },
  { id: 'S13', paths: ['/free-play/record'], title: 'Recorder', chrome: 'shell', back: to('/free-play'), Screen: RecorderScreen },
  { id: 'S14', paths: ['/settings/devices'], title: 'Settings: Devices', chrome: 'settings', back: to('/'), Screen: DevicesScreen },
  { id: 'S15', paths: ['/settings/songs'], title: 'Settings: Songs', chrome: 'settings', back: to('/'), Screen: SongSourcesScreen },
  { id: 'S16', paths: ['/settings/sound'], title: 'Settings: Sound', chrome: 'settings', back: to('/'), Screen: SoundScreen },
  { id: 'S17', paths: ['/settings/general'], title: 'Settings: General', chrome: 'settings', back: to('/'), Screen: GeneralScreen },
  { id: 'S19', paths: ['/store'], title: 'Free song packs', chrome: 'shell', back: to('/'), Screen: StoreScreen },
  { id: 'S20', paths: ['/calibrate'], title: 'Calibration', chrome: 'shell', back: to('/'), Screen: CalibrateScreen },
  { id: 'S21', paths: ['/leaderboard/:chartHash'], title: 'Leaderboard', chrome: 'shell', back: to('/songs'), Screen: LeaderboardScreen },
  { id: 'S22', paths: ['/profile'], title: 'Profile', chrome: 'shell', back: to('/'), Screen: ProfileScreen },
  { id: 'S23', paths: ['/daily'], title: 'Daily challenge', chrome: 'shell', back: to('/'), Screen: DailyScreen },
  { id: 'S24', paths: ['/account'], title: 'Account', chrome: 'shell', back: to('/profile'), Screen: AccountScreen },
  { id: 'auth', paths: ['/auth/callback'], title: 'Signing in', chrome: 'shell', back: null, Screen: AuthCallbackScreen },
  { id: 'landing', paths: ['/landing'], title: 'Year-3.14 — Rhythm-Game Piano Trainer', chrome: 'bare', back: to('/'), Screen: LandingPage },
  { id: 'privacy', paths: ['/privacy'], title: 'Privacy Policy', chrome: 'shell', back: to('/'), Screen: PrivacyScreen },
  { id: 'terms', paths: ['/terms'], title: 'Terms of Use', chrome: 'shell', back: to('/'), Screen: TermsScreen },
  { id: 'design', paths: ['/design'], title: 'Design', chrome: 'bare', back: null, Screen: DesignPage },
];

export const notFound: RouteDef = {
  id: '404',
  paths: [],
  title: 'Page not found',
  chrome: 'shell',
  back: to('/'),
  Screen: NotFoundScreen,
};

/** "/settings" has no screen of its own; it redirects here. */
export const settingsHome = '/settings/devices';
