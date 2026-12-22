import React, { useState } from 'react';

const CREATOR_PHOTO_URL =
  '/assets/aistudio/Messenger_creation_FB1693C9-05FD-461D-86E3-2A6F366932B0_8ffa8c54.jpeg';

export const CreatorCard: React.FC = () => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <aside
      aria-label="Game creator"
      className="shrink-0 w-full lg:w-[228px] xl:w-[248px] bg-[#2F2014] lg:border-l-[3px] border-t-[3px] lg:border-t-0 border-[#1C120A] p-2.5 sm:p-3 lg:p-4 flex items-center justify-center"
    >
      {/* Mobile / Tablet: Compact horizontal card below the game */}
      {/* Desktop (lg+): Clean vertical portrait card beside the game */}
      <div className="w-full max-w-md lg:max-w-none flex flex-row lg:flex-col items-center gap-3 lg:gap-4 rounded-xl bg-[#FFFDF5] border-[3px] border-[#1F140C] shadow-[0_3px_0_#140C07] lg:shadow-[0_6px_0_#140C07] px-3 py-2 lg:p-3.5">
        <div className="relative shrink-0 w-12 h-12 sm:w-14 sm:h-14 lg:w-full lg:h-auto lg:aspect-[3/4] rounded-lg overflow-hidden border-2 border-[#2B1B12] bg-[#4B3423]">
          {imgFailed ? (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#6B492C] to-[#3B2614] text-[#FFF6C2] font-display font-extrabold text-xl lg:text-4xl">
              AS
            </div>
          ) : (
            <img
              src={CREATOR_PHOTO_URL}
              alt="Abu Sayed"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover object-[50%_26%]"
            />
          )}
        </div>

        <div className="min-w-0 flex-1 lg:flex-none lg:w-full lg:text-center lg:pt-1 lg:border-t lg:border-[#E6DEC8]">
          <p className="font-display font-extrabold text-[#2B1B12] leading-tight text-[19px] sm:text-[21px] lg:text-[22px] tracking-wide truncate lg:whitespace-normal">
            <span className="block lg:inline text-[12px] sm:text-[13px] lg:text-[14px] font-sans font-semibold text-[#6F5845] tracking-normal mr-1">
              Created by:{' '}
            </span>
            <span>Abu Sayed</span>
          </p>
        </div>
      </div>
    </aside>
  );
};
