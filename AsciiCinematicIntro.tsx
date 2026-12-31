import { forwardRef, useImperativeHandle } from 'react';
import parodyPoster from '../assets/images/hus_hus_hus_poster_1798727893279.jpg';
import { GraphicsQuality } from '../game/types';

export interface AsciiCinematicIntroHandle {
  /** Returns the static parody poster URL so loading transitions seamlessly without running WebGL */
  captureSnapshot: () => string | null;
}

interface AsciiCinematicIntroProps {
  active: boolean;
  quality?: GraphicsQuality;
}

/**
 * Static crazy parody poster background for the main menu — zero intro animation or WebGL overhead.
 */
export const AsciiCinematicIntro = forwardRef<AsciiCinematicIntroHandle, AsciiCinematicIntroProps>(
  function AsciiCinematicIntro({ active }, ref) {
    useImperativeHandle(
      ref,
      () => ({
        captureSnapshot: () => parodyPoster,
      }),
      [],
    );

    if (!active) return null;

    return (
      <div className="absolute inset-0 z-0 h-full w-full overflow-hidden bg-[#060811] select-none">
        <img
          src={parodyPoster}
          alt="Hus Hus Hus ! parody poster — students bunking with samosas in front of shocked Principal and Coordinator"
          referrerPolicy="no-referrer"
          draggable={false}
          className="h-full w-full object-cover object-center sm:object-[62%_center]"
        />
        {/* Light readability gradient for menu text */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(5,8,16,0.35) 0%, rgba(5,8,16,0.15) 35%, rgba(5,8,16,0.0) 60%)',
          }}
        />
      </div>
    );
  },
);
