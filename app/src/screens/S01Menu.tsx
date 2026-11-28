import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Gauge, Music, Piano, Settings, Store, UserRound } from 'lucide-react';
import { core, type UILanguage } from '../core';
import { tr } from '../core/i18n';
import { MenuButton, MenuList } from '../components';
import { navigate } from '../shell/hashRouter';
import { useDaily } from '../shell/hooks';

export default function MenuScreen() {
  const daily = useDaily();
  const [lang, setLang] = useState<UILanguage>('en');
  useEffect(() => {
    void core.settings.get().then((s) => setLang(s.language));
  }, []);
  const dailyLabel = daily
    ? `${daily.title ?? 'Today\u2019s song'} \u00b7 ${daily.daily.bestToday ? `best today ${daily.daily.bestToday.grade}` : 'not played yet'}`
    : 'One song, one board, every day';
  const list = useRef<HTMLDivElement>(null);

  // Start with the first button focused so the keyboard and gamepad work straight away.
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[data-menu-item]')?.focus();
  }, []);

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[420px] flex-col justify-center gap-8 px-4 py-8">
      <div className="flex flex-col gap-1">
        <p className="text-display font-bold text-text tabular-nums">Year-3.14</p>
        <p className="text-base text-text-muted">{tr(lang, 'tagline')}</p>
      </div>
      <div ref={list}>
        <MenuList label="Main menu">
          <MenuButton label="Play a song" subLabel="Pick from your library" icon={Music} onPress={() => navigate('/songs')} />
          <MenuButton label="Daily challenge" subLabel={dailyLabel} icon={CalendarDays} variant="featured" onPress={() => navigate('/daily')} />
          <MenuButton label="Free play" subLabel="Open keys, chords & 6-track recorder" icon={Piano} onPress={() => navigate('/free-play')} />
          <MenuButton label="Calibrate" subLabel="Dial out your cable and audio lag" icon={Gauge} onPress={() => navigate('/calibrate')} />
          <MenuButton label="Profile" subLabel="Level, XP and achievements" icon={UserRound} onPress={() => navigate('/profile')} />
          <MenuButton label="Settings" subLabel="Devices, songs, sound, language" icon={Settings} onPress={() => navigate('/settings')} />
          <MenuButton label="Free song packs" subLabel="Public-domain pieces, free to add" icon={Store} onPress={() => navigate('/store')} />
        </MenuList>
      </div>
      <p className="text-xs text-text-muted">
        Version 0.1 (early build) · Free ·{' '}
        <a href="#/landing" className="underline hover:text-text">
          About
        </a>
      </p>
    </div>
  );
}
