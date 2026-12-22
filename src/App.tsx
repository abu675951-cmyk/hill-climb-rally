import { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { AnalogGauge } from './components/AnalogGauge';
import { CreatorCard } from './components/CreatorCard';
import { CoinIcon, FuelCanIcon, GemIcon } from './components/HudIcons';
import { MetalPedal } from './components/MetalPedal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { HillClimbEngine, loadPersistedStats } from './game/engine';
import type { HudSnapshot } from './game/types';

function formatNumber(n: number): string {
  return Math.floor(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

const initialStats = loadPersistedStats();

const INITIAL_HUD: HudSnapshot = {
  state: 'TITLE_MENU',
  fuel: 100,
  coins: 0,
  totalCoins: initialStats.totalCoins,
  gems: 0,
  totalGems: initialStats.totalGems,
  distance: 0,
  bestDistance: initialStats.bestDistance,
  isNewBest: false,
  rpm: 0.08,
  boost: 0.06,
  boostCharge: 70,
  boosting: false,
  flips: 0,
  airBonusTotal: 0,
  checkpointBonus: 0,
  lastCheckpoint: 0,
  gameOverReason: null,
  muted: initialStats.muted,
  speedKmh: 0,
};

export default function App() {
  const stageRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<HillClimbEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [keyGas, setKeyGas] = useState(false);
  const [keyBrake, setKeyBrake] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new HillClimbEngine(canvas, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    const onResize = () => engine.handleResize();
    window.addEventListener('resize', onResize);

    const stageEl = stageRef.current;
    const observer =
      typeof ResizeObserver !== 'undefined' && stageEl
        ? new ResizeObserver(() => engine.handleResize())
        : null;
    if (observer && stageEl) {
      observer.observe(stageEl);
    }

    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Keyboard bindings (Arrow keys, WASD, Shift/Space boost, P/Esc pause, R/Enter retry)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;

      if (e.repeat && (e.code === 'Escape' || e.code === 'KeyP' || e.code === 'KeyR' || e.code === 'Enter')) {
        return;
      }

      if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        setKeyGas(true);
        engine.setControl('gas', true);
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        setKeyBrake(true);
        engine.setControl('brake', true);
      } else if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        engine.togglePause();
      } else if (e.code === 'KeyR') {
        if (hud.state === 'PLAYING' || hud.state === 'PAUSED' || hud.state === 'GAME_OVER') {
          e.preventDefault();
          engine.retryGame();
        }
      } else if (e.code === 'Enter' || e.code === 'Space') {
        if (hud.state === 'TITLE_MENU') {
          e.preventDefault();
          engine.startGame();
        } else if (hud.state === 'GAME_OVER') {
          e.preventDefault();
          engine.retryGame();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;

      if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        setKeyGas(false);
        engine.setControl('gas', false);
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        setKeyBrake(false);
        engine.setControl('brake', false);
      }
    };

    const onBlur = () => {
      const engine = engineRef.current;
      setKeyGas(false);
      setKeyBrake(false);
      if (engine) {
        engine.setControl('gas', false);
        engine.setControl('brake', false);
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [hud.state]);

  const handleBrakeChange = useCallback((pressed: boolean) => {
    engineRef.current?.setControl('brake', pressed);
  }, []);

  const handleGasChange = useCallback((pressed: boolean) => {
    engineRef.current?.setControl('gas', pressed);
  }, []);

  const fuelPct = Math.max(0, Math.min(100, hud.fuel));
  const isFuelLow = fuelPct <= 25 && hud.state === 'PLAYING';
  const fuelColor =
    fuelPct <= 18 ? '#EF4444' : fuelPct <= 35 ? '#FACC15' : '#AEEB1D';

  return (
    <div className="flex flex-col lg:flex-row w-screen h-[100dvh] overflow-hidden bg-[#2F2014] select-none touch-none">
      <main
        ref={stageRef}
        className="relative flex-1 min-w-0 min-h-0 overflow-hidden bg-[#7AD8FF] select-none touch-none"
      >
        {/* Live Physics Game Canvas */}
        <canvas ref={canvasRef} className="block w-full h-full" />

        {/* ================= ACTIVE HUD ================= */}
        {(hud.state === 'PLAYING' || hud.state === 'PAUSED') && (
          <>
            {/* TOP LEFT: Fuel bar, Coin counter, Gem counter */}
            <div className="pointer-events-none absolute top-3 left-3 sm:top-4 sm:left-5 flex flex-col gap-1.5 z-20">
            {/* Fuel Bar Row */}
            <div className="flex items-center gap-2">
              <div className={isFuelLow ? 'animate-fuel-low' : ''}>
                <FuelCanIcon className="w-8 h-8 sm:w-10 sm:h-10 drop-shadow-[0_2px_3px_rgba(0,0,0,0.35)]" />
              </div>
              <div
                className="relative h-5 sm:h-6 w-32 sm:w-44 md:w-52 bg-[#CBEFFF] border-[3px] border-[#1E1915] overflow-hidden shadow-[0_3px_0_rgba(28,20,16,0.35)]"
                role="progressbar"
                aria-label="Fuel"
                aria-valuenow={Math.round(fuelPct)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full transition-[width] duration-75"
                  style={{
                    width: `${fuelPct}%`,
                    background: `linear-gradient(180deg, ${fuelPct <= 18 ? '#FF7878' : fuelPct <= 35 ? '#FEF08A' : '#D4FF4D'} 0%, ${fuelColor} 55%, ${fuelPct <= 18 ? '#DC2626' : fuelPct <= 35 ? '#EAB308' : '#7BC712'} 100%)`,
                  }}
                />
                {isFuelLow && (
                  <span className="absolute inset-0 flex items-center justify-center font-display font-extrabold text-[11px] sm:text-xs tracking-wider text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                    LOW FUEL
                  </span>
                )}
              </div>
            </div>

            {/* Coin Counter */}
            <div className="flex items-center gap-2 pl-0.5">
              <CoinIcon className="w-7 h-7 sm:w-8 sm:h-8 drop-shadow-[0_2px_3px_rgba(0,0,0,0.35)]" />
              <span className="font-display font-extrabold tabular-nums text-[24px] sm:text-[30px] leading-none tracking-wide hud-stroke">
                {formatNumber(hud.totalCoins)}
              </span>
            </div>

            {/* Gem Counter */}
            <div className="flex items-center gap-2 pl-0.5">
              <GemIcon className="w-7 h-7 sm:w-8 sm:h-8 drop-shadow-[0_2px_3px_rgba(0,0,0,0.35)]" />
              <span className="font-display font-extrabold tabular-nums text-[22px] sm:text-[28px] leading-none tracking-wide hud-stroke">
                {formatNumber(hud.totalGems)}
              </span>
            </div>
          </div>

          {/* TOP CENTER: Clean distance progress */}
          <div className="pointer-events-none absolute top-2.5 sm:top-3.5 left-1/2 -translate-x-1/2 flex flex-col items-center z-20">
            <span className="font-display font-extrabold tabular-nums text-[28px] sm:text-[36px] leading-none tracking-wide hud-stroke">
              {hud.distance}m
            </span>
            <span className="font-display font-bold tabular-nums text-[14px] sm:text-[16px] leading-tight tracking-wider text-[#FFF7CC] hud-stroke-sm mt-0.5">
              BEST {hud.bestDistance}m
            </span>
          </div>

          {/* TOP RIGHT: Mute + Pause button */}
          <div className="absolute top-3 right-3 sm:top-4 sm:right-5 flex items-center gap-2.5 z-20">
            <button
              type="button"
              onClick={() => engineRef.current?.toggleMute()}
              aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
              className="metal-icon-btn flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-lg cursor-pointer text-[#1F2429] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300"
            >
              {hud.muted ? <VolumeX className="w-5 h-5" strokeWidth={2.6} /> : <Volume2 className="w-5 h-5" strokeWidth={2.6} />}
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.togglePause()}
              aria-label={hud.state === 'PAUSED' ? 'Resume game' : 'Pause game'}
              className="metal-icon-btn flex items-center justify-center w-11 h-11 sm:w-12 sm:h-12 rounded-lg cursor-pointer text-[#1F2429] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300"
            >
              {hud.state === 'PAUSED' ? (
                <Play className="w-6 h-6 fill-[#1F2429]" strokeWidth={2.4} />
              ) : (
                <Pause className="w-6 h-6 fill-[#1F2429]" strokeWidth={2.4} />
              )}
            </button>
          </div>

          {/* BOTTOM CONTROLS: Brake pedal (left), Nitro + RPM + Boost gauges (center), Gas pedal (right) */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between px-3 sm:px-6 md:px-10 z-20">
            {/* Bottom Left: Metallic BRAKE Pedal */}
            <MetalPedal
              label="BRAKE"
              pressedExternally={keyBrake}
              onPressChange={handleBrakeChange}
            />

            {/* Bottom Center: RPM & BOOST circular analog gauges (no extra button clutter) */}
            <div className="relative flex items-end gap-2 sm:gap-5 mb-0">
              <AnalogGauge label="RPM" value={hud.rpm} redlineStart={0.78} />
              <AnalogGauge label="BOOST" value={hud.boost} redlineStart={0.76} accentGlow={hud.boost > 0.72} />
            </div>

            {/* Bottom Right: Metallic GAS Pedal */}
            <MetalPedal
              label="GAS"
              pressedExternally={keyGas}
              onPressChange={handleGasChange}
            />
          </div>
        </>
      )}

      {/* ================= TITLE MENU OVERLAY ================= */}
      {hud.state === 'TITLE_MENU' && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-start pt-[8vh] sm:pt-[10vh] px-4 bg-gradient-to-b from-[#33B5EE]/35 via-transparent to-black/25 pointer-events-none">
          <h1
            className="font-display font-extrabold uppercase tracking-wider text-center hud-stroke-title leading-[0.95] text-balance"
            style={{ fontSize: 'clamp(44px, 7.8vw, 84px)' }}
          >
            Hill Climb Rally
          </h1>

          {/* Clean unboxed personal best summary */}
          <div className="mt-3 flex items-center gap-3 font-display font-bold text-[18px] sm:text-[22px] tracking-wide hud-stroke-sm tabular-nums">
            <span>BEST {hud.bestDistance}m</span>
            <span aria-hidden="true">·</span>
            <span>{formatNumber(hud.totalCoins)} COINS</span>
            <span aria-hidden="true">·</span>
            <span>{formatNumber(hud.totalGems)} GEMS</span>
          </div>

          {/* Primary Start Action */}
          <button
            type="button"
            onClick={() => engineRef.current?.startGame()}
            className="pointer-events-auto mt-7 flex items-center justify-center gap-3 px-10 py-3.5 rounded-2xl bg-gradient-to-b from-[#FF5447] via-[#E11D1D] to-[#B01212] text-white font-display font-extrabold text-[28px] sm:text-[32px] tracking-wider border-[3.5px] border-[#26110D] shadow-[0_7px_0_#26110D,0_14px_26px_rgba(0,0,0,0.35)] hover:brightness-105 active:translate-y-1.5 active:shadow-[0_2px_0_#26110D] transition-[transform,box-shadow,filter] duration-100 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300"
          >
            <Play className="w-7 h-7 fill-white" />
            <span>PLAY</span>
          </button>

          {/* Install App / APK Export */}
          <PWAInstallButton variant="title" />

          {/* Compact plain-language controls hint */}
          <p className="mt-4 font-display font-bold text-[15px] sm:text-[17px] tracking-wide text-white hud-stroke-sm text-center">
            Brake / Reverse (A / ←) · Gas (D / →)
          </p>
        </div>
      )}

      {/* ================= PAUSE OVERLAY ================= */}
      {hud.state === 'PAUSED' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#FFFDF5] border-[4px] border-[#2B1B12] shadow-[0_10px_0_#2B1B12,0_20px_36px_rgba(0,0,0,0.45)] p-6 flex flex-col items-center">
            <h2 className="font-display font-extrabold text-[40px] leading-none tracking-wide text-[#2B1B12] uppercase">
              Paused
            </h2>

            <div className="mt-4 w-full flex justify-center gap-6 text-sm font-semibold text-[#5C4534] tabular-nums">
              <span>Distance: {hud.distance}m</span>
              <span>Coins: +{formatNumber(hud.coins)}</span>
            </div>

            <div className="mt-6 w-full flex flex-col gap-3">
              <button
                type="button"
                onClick={() => engineRef.current?.togglePause()}
                className="w-full py-3 rounded-xl bg-gradient-to-b from-[#9CF030] to-[#65B812] text-[#1D3305] font-display font-extrabold text-[24px] tracking-wider border-[3px] border-[#1E2E0B] shadow-[0_4px_0_#1E2E0B] hover:brightness-105 active:translate-y-1 active:shadow-[0_1px_0_#1E2E0B] transition-[transform,box-shadow] cursor-pointer"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.retryGame()}
                className="w-full py-2.5 rounded-xl bg-gradient-to-b from-[#FDE047] to-[#EAB308] text-[#3B2304] font-display font-extrabold text-[22px] tracking-wider border-[3px] border-[#3B2304] shadow-[0_4px_0_#3B2304] hover:brightness-105 active:translate-y-1 active:shadow-[0_1px_0_#3B2304] transition-[transform,box-shadow] cursor-pointer"
              >
                Restart
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.returnToTitle()}
                className="w-full py-2 rounded-xl bg-[#E7E5E4] text-[#292524] font-display font-bold text-[19px] tracking-wide border-[2.5px] border-[#44403C] hover:bg-[#D6D3D1] transition-colors cursor-pointer"
              >
                Main Menu
              </button>
              <PWAInstallButton variant="modal" />
            </div>
          </div>
        </div>
      )}

      {/* ================= GAME OVER OVERLAY ================= */}
      {hud.state === 'GAME_OVER' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/52 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#FFFDF5] border-[4px] border-[#2B1B12] shadow-[0_12px_0_#2B1B12,0_24px_42px_rgba(0,0,0,0.5)] p-6 sm:p-7 flex flex-col items-center">
            <h2 className="font-display font-extrabold text-[44px] leading-none tracking-wide text-[#DC2626] uppercase text-center">
              {hud.gameOverReason === 'OUT_OF_FUEL' ? 'Out of Fuel' : 'Driver Down'}
            </h2>
            <p className="mt-1 font-display font-bold text-[19px] tracking-wider text-[#5C4534] uppercase">
              {hud.lastCheckpoint > 0 ? `Checkpoint ${hud.lastCheckpoint}m` : 'Game Over'}
            </p>

            {/* Run Summary Grid */}
            <div className="mt-5 w-full grid grid-cols-2 gap-x-6 gap-y-4 border-y-2 border-[#E5DEC9] py-4">
              <div className="flex flex-col">
                <span className="text-xs font-semibold text-[#7A6351] uppercase tracking-wider">Distance</span>
                <div className="flex items-baseline gap-2">
                  <span className="font-display font-extrabold text-[34px] leading-none text-[#2B1B12] tabular-nums">
                    {hud.distance}m
                  </span>
                  {hud.isNewBest && (
                    <span className="font-display font-extrabold text-[15px] text-[#15803D]">NEW BEST</span>
                  )}
                </div>
                <span className="text-xs text-[#7A6351] tabular-nums mt-0.5">Best: {hud.bestDistance}m</span>
              </div>

              <div className="flex flex-col">
                <span className="text-xs font-semibold text-[#7A6351] uppercase tracking-wider">Coins Earned</span>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <CoinIcon className="w-6 h-6 shrink-0" />
                  <span className="font-display font-extrabold text-[34px] leading-none text-[#2B1B12] tabular-nums">
                    +{formatNumber(hud.coins)}
                  </span>
                </div>
                <span className="text-xs text-[#7A6351] tabular-nums mt-0.5">
                  Total: {formatNumber(hud.totalCoins)}
                </span>
              </div>

              <div className="flex flex-col">
                <span className="text-xs font-semibold text-[#7A6351] uppercase tracking-wider">Gems</span>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <GemIcon className="w-5 h-5 shrink-0" />
                  <span className="font-display font-extrabold text-[26px] leading-none text-[#2B1B12] tabular-nums">
                    +{hud.gems}
                  </span>
                </div>
              </div>

              <div className="flex flex-col">
                <span className="text-xs font-semibold text-[#7A6351] uppercase tracking-wider">Stunt Bonus</span>
                <span className="font-display font-extrabold text-[26px] leading-none text-[#2B1B12] tabular-nums mt-0.5">
                  {hud.flips > 0 ? `${hud.flips} Flip${hud.flips > 1 ? 's' : ''}` : formatNumber(hud.airBonusTotal)}
                </span>
              </div>
            </div>

            {/* Quick Retry Action */}
            <div className="mt-6 w-full flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.retryGame()}
                className="w-full flex items-center justify-center gap-2.5 py-3.5 rounded-xl bg-gradient-to-b from-[#FF5447] via-[#E11D1D] to-[#B01212] text-white font-display font-extrabold text-[28px] tracking-wider border-[3px] border-[#26110D] shadow-[0_6px_0_#26110D] hover:brightness-105 active:translate-y-1.5 active:shadow-[0_1px_0_#26110D] transition-[transform,box-shadow,filter] cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300"
              >
                <RotateCcw className="w-6 h-6" strokeWidth={3} />
                <span>Restart</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.returnToTitle()}
                className="w-full py-2 text-[#5C4534] font-display font-bold text-[18px] tracking-wide hover:text-[#2B1B12] transition-colors cursor-pointer"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
      </main>

      <CreatorCard />
    </div>
  );
}
