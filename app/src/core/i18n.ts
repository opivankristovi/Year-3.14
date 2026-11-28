import type { UILanguage } from './types';

export const LANGUAGE_OPTIONS: { id: UILanguage; label: string; native: string }[] = [
  { id: 'en', label: 'English', native: 'English' },
  { id: 'es', label: 'Spanish', native: 'Español' },
  { id: 'fr', label: 'French', native: 'Français' },
  { id: 'de', label: 'German', native: 'Deutsch' },
  { id: 'ja', label: 'Japanese', native: '日本語' },
];

const DICT: Record<UILanguage, Record<string, string>> = {
  en: {
    tagline: 'Every note on the clock. Every run on the board.',
    playSong: 'Play a song',
    daily: 'Daily challenge',
    freePlay: 'Free play',
    calibrate: 'Calibrate',
    profile: 'Profile',
    settings: 'Settings',
    store: 'Song store',
    generalHint: 'Highway visuals, text size, default labels, language, and keyboard shortcuts.',
  },
  es: {
    tagline: 'Cada nota a tiempo. Cada partida en la clasificación.',
    playSong: 'Tocar una canción',
    daily: 'Reto diario',
    freePlay: 'Juego libre',
    calibrate: 'Calibrar',
    profile: 'Perfil',
    settings: 'Ajustes',
    store: 'Tienda de canciones',
    generalHint: 'Visuales, tamaño de texto, etiquetas, idioma y atajos de teclado.',
  },
  fr: {
    tagline: 'Chaque note en rythme. Chaque session au classement.',
    playSong: 'Jouer un morceau',
    daily: 'Défi du jour',
    freePlay: 'Jeu libre',
    calibrate: 'Calibrer',
    profile: 'Profil',
    settings: 'Paramètres',
    store: 'Boutique',
    generalHint: 'Affichage, taille du texte, étiquettes, langue et raccourcis clavier.',
  },
  de: {
    tagline: 'Jede Note im Takt. Jeder Lauf in der Rangliste.',
    playSong: 'Lied spielen',
    daily: 'Tagesherausforderung',
    freePlay: 'Freies Spiel',
    calibrate: 'Kalibrieren',
    profile: 'Profil',
    settings: 'Einstellungen',
    store: 'Lieder-Shop',
    generalHint: 'Anzeige, Textgröße, Notenbeschriftung, Sprache und Tastenkürzel.',
  },
  ja: {
    tagline: 'すべての音を正確に。すべての記録をボードに。',
    playSong: '曲をプレイ',
    daily: 'デイリーチャレンジ',
    freePlay: 'フリープレイ',
    calibrate: '遅延キャリブレーション',
    profile: 'プロフィール',
    settings: '設定',
    store: 'ソングストア',
    generalHint: 'ハイウェイ表示、文字サイズ、ラベル、言語、ショートカット設定。',
  },
};

export function tr(lang: UILanguage | undefined, key: string): string {
  const table = DICT[lang ?? 'en'] ?? DICT.en;
  return table[key] ?? DICT.en[key] ?? key;
}

export function applyDocumentLanguage(lang: UILanguage) {
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}
