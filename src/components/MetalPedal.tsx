import React, { useRef, useState } from 'react';

interface MetalPedalProps {
  label: 'BRAKE' | 'GAS';
  pressedExternally?: boolean;
  onPressChange: (pressed: boolean) => void;
}

/**
 * Brushed-aluminum pedal matching the classic Hill Climb Racing screenshot:
 * 2x3 recessed holes, beveled edges, metallic mounting stem, and tactile multi-touch feedback.
 */
export const MetalPedal: React.FC<MetalPedalProps> = ({
  label,
  pressedExternally = false,
  onPressChange,
}) => {
  const [pointerDown, setPointerDown] = useState(false);
  const activePointerId = useRef<number | null>(null);

  const isPressed = pointerDown || pressedExternally;

  const handleDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerId.current = e.pointerId;
    setPointerDown(true);
    onPressChange(true);
  };

  const handleUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (activePointerId.current === e.pointerId || activePointerId.current !== null) {
      activePointerId.current = null;
      setPointerDown(false);
      onPressChange(false);
    }
  };

  return (
    <div className="relative flex flex-col items-center pointer-events-none">
      <button
        type="button"
        onPointerDown={handleDown}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        onLostPointerCapture={handleUp}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={label}
        aria-pressed={isPressed}
        className={`pointer-events-auto relative flex flex-col items-center justify-between rounded-[14px] cursor-pointer touch-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300 ${
          isPressed ? 'metal-pedal metal-pedal-active' : 'metal-pedal'
        }`}
        style={{
          width: 'clamp(92px, 12vw, 134px)',
          height: 'clamp(112px, 15vw, 156px)',
          padding: 'clamp(10px, 1.4vw, 15px) clamp(10px, 1.3vw, 14px) clamp(8px, 1vw, 12px)',
        }}
      >
        {/* 2 rows x 3 cols perforated grip holes */}
        <div className="grid grid-cols-3 gap-[clamp(6px,0.9vw,10px)] w-full">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <span
              key={idx}
              className="metal-hole block rounded-full aspect-square w-full"
              aria-hidden="true"
            />
          ))}
        </div>

        {/* Crisp stamped pedal label */}
        <span
          className="font-display font-extrabold tracking-[0.06em] text-[#1A1A1A] leading-none"
          style={{ fontSize: 'clamp(18px, 2vw, 24px)' }}
        >
          {label}
        </span>
      </button>

      {/* Metallic mounting stem anchored into bottom edge */}
      <div
        className="metal-stem -mt-1.5"
        style={{
          width: 'clamp(28px, 3.6vw, 40px)',
          height: 'clamp(18px, 2.5vw, 28px)',
        }}
        aria-hidden="true"
      />
    </div>
  );
};
