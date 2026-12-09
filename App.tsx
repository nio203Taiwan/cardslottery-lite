import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_SETTINGS, START_TEMP } from './types';
import type { Card, Settings, Thermo } from './types';
import * as db from './services/db';
import Snowfall from './components/Snowfall';
import ImageModal from './components/ImageModal';
import Importer from './components/Importer';
import Stage from './components/Stage';

type Tab = 'import' | 'stage';
interface Track { name: string; blob: Blob }

const EMPTY_THERMO: Thermo = { temp: START_TEMP, shared: 0, history: [] };
const byName = (a: Card, b: Card) => a.name.localeCompare(b.name, 'zh-Hant', { numeric: true });

const App: React.FC = () => {
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>('import');
  const [cards, setCards] = useState<Card[]>([]);
  const cardsRef = useRef<Card[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [thermo, setThermo] = useState<Thermo>(EMPTY_THERMO);
  const [currentIds, setCurrentIds] = useState<string[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const trackIdx = useRef(0);

  const commitCards = (next: Card[]) => { cardsRef.current = next; setCards(next); };

  // ---------- 載入 ----------
  useEffect(() => {
    (async () => {
      try {
        const [cs, st, th, tr, cur] = await Promise.all([
          db.getAllCards(), db.getKV<Settings>('settings'), db.getKV<Thermo>('thermo'),
          db.getKV<Track[]>('music'), db.getKV<string[]>('current'),
        ]);
        // 舊版資料可能多了判讀欄位，只取需要的欄位
        const clean = cs.map(c => ({ id: c.id, name: c.name, dataUrl: c.dataUrl, excluded: !!c.excluded, drawn: !!c.drawn })).sort(byName);
        commitCards(clean);
        if (st) setSettings({ perDraw: st.perDraw ?? DEFAULT_SETTINGS.perDraw, plannedCards: st.plannedCards ?? DEFAULT_SETTINGS.plannedCards, autoMusic: st.autoMusic ?? DEFAULT_SETTINGS.autoMusic });
        if (th) setThermo(th);
        if (tr) setTracks(tr);
        if (cur) setCurrentIds(cur);
        if (clean.length) setTab('stage');
      } catch (e) {
        console.error(e);
        alert('瀏覽器資料庫無法使用（可能是無痕模式）。照片仍可匯入，但重新整理後會遺失。');
      }
      setLoaded(true);
    })();
  }, []);

  const saveThermo = (t: Thermo) => { setThermo(t); db.setKV('thermo', t); };
  const saveCurrent = (ids: string[]) => { setCurrentIds(ids); db.setKV('current', ids); };

  // ---------- 匯入與檢查 ----------
  const addCards = async (cs: Card[]) => {
    await db.putCards(cs);
    commitCards([...cardsRef.current, ...cs].sort(byName));
  };
  const clearAll = async () => {
    await db.clearCards();
    commitCards([]);
    saveThermo(EMPTY_THERMO);
    saveCurrent([]);
  };
  const toggleExclude = (id: string) => {
    const next = cardsRef.current.map(c => (c.id === id ? { ...c, excluded: !c.excluded } : c));
    commitCards(next);
    const c = next.find(x => x.id === id);
    if (c) db.putCard(c);
  };

  // ---------- 配樂 ----------
  const fadeTo = (target: number, ms = 1200, then?: () => void) => {
    const a = audioRef.current;
    if (!a) return;
    const start = a.volume, t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      a.volume = start + (target - start) * k;
      if (k < 1) requestAnimationFrame(step); else then?.();
    };
    step();
  };
  const playNext = () => {
    if (!tracks.length) return;
    if (!audioRef.current) audioRef.current = new Audio();
    const a = audioRef.current;
    if (a.src) URL.revokeObjectURL(a.src);
    a.src = URL.createObjectURL(tracks[trackIdx.current % tracks.length].blob);
    trackIdx.current++;
    a.volume = 0;
    a.loop = true;
    a.play().then(() => { setPlaying(true); fadeTo(0.5); }).catch(() => setPlaying(false));
  };
  const stopMusic = () => fadeTo(0, 1500, () => { audioRef.current?.pause(); setPlaying(false); });
  const toggleMusic = () => {
    const a = audioRef.current;
    if (playing) stopMusic();
    else if (a?.src) { a.play().then(() => { setPlaying(true); fadeTo(0.5); }).catch(() => {}); }
    else playNext();
  };
  const addMusic = async (files: File[]) => {
    const next = [...tracks, ...files.map(f => ({ name: f.name, blob: f as Blob }))];
    setTracks(next);
    await db.setKV('music', next);
  };
  const clearMusic = async () => { audioRef.current?.pause(); setPlaying(false); setTracks([]); await db.setKV('music', []); };

  // ---------- 抽卡與溫度計 ----------
  const step = (100 - START_TEMP) * 0.85 / Math.max(1, settings.plannedCards);

  const draw = useCallback(() => {
    if (drawing) return;
    const pool = cardsRef.current.filter(c => !c.excluded && !c.drawn);
    if (!pool.length) return;
    const k = Math.min(settings.perDraw, pool.length);
    const tmp = [...pool];
    const picked: Card[] = [];
    for (let i = 0; i < k; i++) picked.push(tmp.splice(Math.floor(Math.random() * tmp.length), 1)[0]);

    setDrawing(true);
    if (settings.autoMusic) playNext();
    setTimeout(() => {
      const ids = picked.map(c => c.id);
      const next = cardsRef.current.map(c => (ids.includes(c.id) ? { ...c, drawn: true } : c));
      commitCards(next);
      db.putCards(next.filter(c => ids.includes(c.id)));
      saveCurrent(ids);
      setThermo(prev => {
        const shared = prev.shared + k;
        const temp = shared >= settings.plannedCards || pool.length === k ? 100 : Math.min(96, prev.temp + step * k);
        const t: Thermo = { temp, shared, history: [...prev.history, { temp: prev.temp, shared: prev.shared, drawIds: ids }].slice(-50) };
        db.setKV('thermo', t);
        if (temp >= 100 && prev.temp < 100) setTimeout(() => { setCelebrating(true); stopMusic(); }, 1600);
        return t;
      });
      setDrawing(false);
    }, 900);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing, settings, step, tracks]);

  const applause = useCallback(() => {
    setThermo(prev => {
      if (!prev.shared || prev.temp >= 100) return prev;
      const t: Thermo = { ...prev, temp: Math.min(96, prev.temp + 1.5), history: [...prev.history, { temp: prev.temp, shared: prev.shared }].slice(-50) };
      db.setKV('thermo', t);
      return t;
    });
  }, []);

  const undo = useCallback(() => {
    setThermo(prev => {
      const last = prev.history[prev.history.length - 1];
      if (!last) return prev;
      if (last.drawIds?.length) {
        const ids = last.drawIds;
        const next = cardsRef.current.map(c => (ids.includes(c.id) ? { ...c, drawn: false } : c));
        commitCards(next);
        db.putCards(next.filter(c => ids.includes(c.id)));
        saveCurrent([]);
      }
      const t: Thermo = { temp: last.temp, shared: last.shared, history: prev.history.slice(0, -1) };
      db.setKV('thermo', t);
      return t;
    });
  }, []);

  const resetStage = () => {
    const next = cardsRef.current.map(c => ({ ...c, drawn: false }));
    commitCards(next);
    db.putCards(next);
    saveThermo(EMPTY_THERMO);
    saveCurrent([]);
    setCelebrating(false);
  };

  const changeSettings = (s: Partial<Settings>) => {
    setSettings(prev => { const n = { ...prev, ...s }; db.setKV('settings', n); return n; });
  };

  // ---------- 快捷鍵（只在抽卡舞台） ----------
  useEffect(() => {
    if (tab !== 'stage') return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select')) return;
      if (zoom) return;
      if (celebrating) { setCelebrating(false); return; }
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'enter') { e.preventDefault(); draw(); }
      else if (k === 'h') applause();
      else if (k === 'u') undo();
      else if (k === 'm') toggleMusic();
      else if (k === 'f') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!loaded) return <div className="min-h-screen flex items-center justify-center text-xl">載入中…</div>;

  const current = currentIds.map(id => cards.find(c => c.id === id)).filter(Boolean) as Card[];
  const remaining = cards.filter(c => !c.excluded && !c.drawn).length;
  const tabs: [Tab, string][] = [['import', '1 匯入與檢查'], ['stage', '2 抽卡舞台']];

  return (
    <div className="min-h-screen relative">
      <Snowfall />
      <nav className="relative z-10 h-16 flex items-center justify-between px-4 lg:px-8 bg-pine-2/80 border-b border-gold/40">
        <div className="font-serif text-lg lg:text-xl text-gold whitespace-nowrap">暖心抽卡・馬公國小</div>
        <div className="flex gap-1 lg:gap-2">
          {tabs.map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`rounded-full px-3 lg:px-5 py-2 text-sm lg:text-base ${tab === k ? 'bg-gold text-pine font-bold' : 'text-cream/80 hover:bg-cream/10'}`}>{l}</button>
          ))}
        </div>
      </nav>
      <main className={`relative z-10 ${tab === 'stage' ? '' : 'p-4 lg:p-8'}`}>
        {tab === 'import' && (
          <Importer cards={cards} onAdd={addCards} onClear={clearAll} onToggleExclude={toggleExclude} onZoom={setZoom}
            tracks={tracks.map(t => t.name)} onAddMusic={addMusic} onClearMusic={clearMusic} onNext={() => setTab('stage')} />
        )}
        {tab === 'stage' && (
          <Stage current={current} settings={settings} thermo={thermo} remaining={remaining}
            drawing={drawing} celebrating={celebrating}
            music={{ has: tracks.length > 0, playing, toggle: toggleMusic }}
            onDraw={draw} onApplause={applause} onUndo={undo} onReset={resetStage}
            onSettings={changeSettings} onZoom={setZoom} onDismiss={() => setCelebrating(false)} />
        )}
      </main>
      <ImageModal src={zoom} onClose={() => setZoom(null)} />
    </div>
  );
};

export default App;
