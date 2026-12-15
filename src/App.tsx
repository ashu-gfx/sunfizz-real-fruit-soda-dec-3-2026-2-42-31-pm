import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BubblesIcon,
  ChevronIcon,
  LeafIcon,
  MenuGridIcon,
  PeachIcon,
  SunIcon,
} from './components/SunfizzIcons';
import { FLAVOURS, STORY_STEPS } from './data/flavours';
import { SunfizzEngine } from './three/SunfizzEngine';

const SCRAMBLE_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

interface RollingTitle {
  current: string;
  previous: string | null;
  dir: 'up' | 'down';
  key: number;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const heroRef = useRef<HTMLDivElement | null>(null);
  const storyRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SunfizzEngine | null>(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const [activeFlavourIdx, setActiveFlavourIdx] = useState(0);
  const [rollingTitle, setRollingTitle] = useState<RollingTitle>({
    current: FLAVOURS[0].name,
    previous: null,
    dir: 'up',
    key: 0,
  });

  // Story copy & decode reveal state
  const [storyStep, setStoryStep] = useState(0);
  const [displayedStep, setDisplayedStep] = useState(0);
  const [blurred, setBlurred] = useState(false);
  const [bodyBlurred, setBodyBlurred] = useState(false);
  const [showBars, setShowBars] = useState(false);
  const [scrambledTitle, setScrambledTitle] = useState(STORY_STEPS[0].title);

  const decodeTimersRef = useRef<{ t1?: number; t2?: number; raf?: number }>({});

  const runDecodeReveal = useCallback((nextStep: number) => {
    const timers = decodeTimersRef.current;
    if (timers.t1) window.clearTimeout(timers.t1);
    if (timers.t2) window.clearTimeout(timers.t2);
    if (timers.raf) window.cancelAnimationFrame(timers.raf);

    const target = STORY_STEPS[nextStep];
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplayedStep(nextStep);
      setScrambledTitle(target.title);
      setBlurred(false);
      setBodyBlurred(false);
      setShowBars(false);
      return;
    }

    // Blur out tag & body, show placeholder bars for 230ms
    setBlurred(true);
    setBodyBlurred(true);
    setShowBars(true);

    timers.t1 = window.setTimeout(() => {
      setDisplayedStep(nextStep);
      setShowBars(false);
      setBlurred(false); // Tag returns at once

      const start = performance.now();
      const duration = 520;
      const targetStr = target.title;

      const stepScramble = (now: number) => {
        const p = Math.min(1, (now - start) / duration);
        const resolvedCount = Math.floor(p * targetStr.length);
        let out = '';
        for (let i = 0; i < targetStr.length; i++) {
          const ch = targetStr[i];
          if (ch === ' ') {
            out += ' ';
          } else if (i < resolvedCount || p >= 1) {
            out += ch;
          } else {
            out += SCRAMBLE_GLYPHS[Math.floor(Math.random() * SCRAMBLE_GLYPHS.length)];
          }
        }
        setScrambledTitle(out);
        if (p < 1) {
          timers.raf = window.requestAnimationFrame(stepScramble);
        } else {
          setScrambledTitle(targetStr);
        }
      };
      timers.raf = window.requestAnimationFrame(stepScramble);

      // Body fades back in 160ms later
      timers.t2 = window.setTimeout(() => {
        setBodyBlurred(false);
      }, 160);
    }, 230);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new SunfizzEngine(canvas, {
      heroEl: heroRef.current,
      storyEl: storyRef.current,
      onFlavourChange: (fIdx, dir) => {
        setActiveFlavourIdx(fIdx);
        const nextName = FLAVOURS[fIdx].name;
        setRollingTitle((prev) => {
          if (prev.current === nextName) return prev;
          return {
            current: nextName,
            previous: prev.current,
            dir: dir >= 0 ? 'up' : 'down',
            key: prev.key + 1,
          };
        });
      },
      onStoryStepChange: (nextStep) => {
        setStoryStep(nextStep);
        runDecodeReveal(nextStep);
      },
    });
    engineRef.current = engine;

    return () => {
      const timers = decodeTimersRef.current;
      if (timers.t1) window.clearTimeout(timers.t1);
      if (timers.t2) window.clearTimeout(timers.t2);
      if (timers.raf) window.cancelAnimationFrame(timers.raf);
      engine.dispose();
      engineRef.current = null;
    };
  }, [runDecodeReveal]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const handleStoryIconClick = (idx: number) => {
    if (idx === 3) {
      engineRef.current?.scrollToY(7.05);
      return;
    }
    const targetY = 0.75 + ((idx + 0.5) / 3) * (3.3 - 0.75);
    engineRef.current?.scrollToY(targetY);
  };

  const activeStepCopy = STORY_STEPS[displayedStep];

  return (
    <>
      {/* 1. Full-screen WebGL canvas */}
      <canvas id="gl" ref={canvasRef} />

      {/* 2. Fixed Header Nav */}
      <header className="nav">
        <button
          type="button"
          className="nav-logo"
          aria-label="SUNFIZZ Home"
          onClick={() => engineRef.current?.scrollToY(0)}
        >
          SUNFIZZ<sup>™</sup>
        </button>

        <div className="nav-right">
          <button
            type="button"
            className="nav-menu-btn"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <MenuGridIcon />
            <span className="nav-menu-label">MENU</span>
          </button>

          <button
            type="button"
            className="nav-shop-btn"
            onClick={() => engineRef.current?.scrollToY(7.05)}
          >
            SHOP
          </button>
        </div>
      </header>

      {/* 3. Hero Overlay */}
      <div id="hero" ref={heroRef}>
        <h1 className="title" aria-live="polite">
          <span key={rollingTitle.key} className="title-track">
            {rollingTitle.previous && (
              <span className={`title-line outgoing dir-${rollingTitle.dir}`} aria-hidden="true">
                {rollingTitle.previous}
              </span>
            )}
            <span
              className={`title-line ${rollingTitle.previous ? 'incoming' : ''} dir-${rollingTitle.dir}`}
            >
              {rollingTitle.current}
            </span>
          </span>
        </h1>

        <div className="hero-arrows">
          <button
            type="button"
            className="hero-arrow"
            aria-label="Previous flavour"
            onClick={() => engineRef.current?.prevBottle()}
          >
            <ChevronIcon dir="left" />
          </button>
          <button
            type="button"
            className="hero-arrow"
            aria-label="Next flavour"
            onClick={() => engineRef.current?.nextBottle()}
          >
            <ChevronIcon dir="right" />
          </button>
        </div>

        <div className="strip" aria-hidden="true" />
      </div>

      {/* 4. Story Overlay */}
      <div id="story" ref={storyRef}>
        <div className="story-icons" role="tablist" aria-label="Story chapters">
          <button
            type="button"
            role="tab"
            aria-selected={storyStep === 0}
            aria-label="Real Fruit"
            className={`story-icon-btn ${storyStep === 0 ? 'active' : ''}`}
            onClick={() => handleStoryIconClick(0)}
          >
            <LeafIcon size={24} />
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={storyStep === 1}
            aria-label="Light Fizz"
            className={`story-icon-btn ${storyStep === 1 ? 'active' : ''}`}
            onClick={() => handleStoryIconClick(1)}
          >
            <BubblesIcon size={24} />
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={storyStep === 2}
            aria-label="No Sugar Added"
            className={`story-icon-btn ${storyStep === 2 ? 'active' : ''}`}
            onClick={() => handleStoryIconClick(2)}
          >
            <PeachIcon size={24} />
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={false}
            aria-label="Bottle Lineup"
            className="story-icon-btn"
            onClick={() => handleStoryIconClick(3)}
          >
            <SunIcon size={24} />
          </button>
        </div>

        <div className="story-copy">
          <div className={`story-tag ${blurred ? 'blurred' : ''}`}>
            <span className="story-tag-box" aria-hidden="true">
              {displayedStep === 0 && <LeafIcon size={13} />}
              {displayedStep === 1 && <BubblesIcon size={13} />}
              {displayedStep === 2 && <PeachIcon size={13} />}
            </span>
            <span>{activeStepCopy.tag}</span>
          </div>

          <h2 className="stitle">
            <span className={`stitle-text ${showBars ? 'hidden-behind-bars' : ''}`}>
              {scrambledTitle}
            </span>
            <span className={`placeholder-bars ${showBars ? 'visible' : ''}`} aria-hidden="true">
              <span className="placeholder-bar bar-1" />
              <span className="placeholder-bar bar-2" />
            </span>
          </h2>

          <p className={`story-body ${bodyBlurred ? 'blurred' : ''}`}>{activeStepCopy.body}</p>
        </div>
      </div>

      {/* Navigation Drawer */}
      <div
        className={`menu-backdrop ${menuOpen ? 'open' : ''}`}
        aria-hidden={!menuOpen}
        onClick={(e) => {
          if (e.target === e.currentTarget) setMenuOpen(false);
        }}
      >
        <nav className="menu-drawer" aria-label="Site navigation">
          <div>
            <div className="flex items-center justify-between border-b border-[#FFF3EC]/15 pb-5">
              <span className="font-[var(--disp)] text-3xl font-black italic tracking-tight text-[#FFF3EC]">
                SUNFIZZ
              </span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="rounded-full border border-[#FFF3EC]/35 px-4 py-1.5 text-xs font-bold tracking-widest text-[#FFF3EC] transition-colors hover:bg-[#FFF3EC] hover:text-[#4A1E17]"
              >
                CLOSE
              </button>
            </div>

            <div className="mt-8">
              <p className="mb-3 text-[11px] font-bold tracking-[0.16em] text-[#FFF3EC]/55 uppercase">
                Story
              </p>
              <div className="flex flex-col gap-2">
                {[
                  { label: '01. Flavours', y: 0 },
                  { label: '02. Real Fruit', y: 1.175 },
                  { label: '03. Manifesto', y: 4.475 },
                  { label: '04. Bottle Lineup', y: 7.05 },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      engineRef.current?.scrollToY(item.y);
                    }}
                    className="py-1.5 text-left font-[var(--disp)] text-4xl font-black italic tracking-tight text-[#FFF3EC] transition-colors hover:text-[#F5B39A]"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-9">
              <p className="mb-3 text-[11px] font-bold tracking-[0.16em] text-[#FFF3EC]/55 uppercase">
                8 Flavours
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                {FLAVOURS.map((flavour) => {
                  const isActive = activeFlavourIdx === flavour.id;
                  return (
                    <button
                      key={flavour.id}
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        engineRef.current?.selectFlavour(flavour.id);
                      }}
                      className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-xs font-bold tracking-wider transition-colors ${
                        isActive
                          ? 'border-[#FFF3EC] bg-[#FFF3EC] text-[#4A1E17]'
                          : 'border-[#FFF3EC]/20 text-[#FFF3EC] hover:border-[#FFF3EC]/60'
                      }`}
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: flavour.liquid }}
                      />
                      <span className="truncate">{flavour.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-8 border-t border-[#FFF3EC]/15 pt-5 text-xs text-[#FFF3EC]/70">
            330 ml · 92 kcal · 18% real fruit juice · No sugar added
          </div>
        </nav>
      </div>

      {/* 5. Empty 805vh Scroll Track */}
      <div id="track" />
    </>
  );
}
