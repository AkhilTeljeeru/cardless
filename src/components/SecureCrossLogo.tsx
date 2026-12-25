import React from 'react';

interface SecureCrossLogoProps {
  compact?: boolean;
}

/**
 * Original SecureCross shield-check brand mark matching the reference header screenshots.
 */
export const SecureCrossLogo: React.FC<SecureCrossLogoProps> = ({ compact = false }) => {
  return (
    <div className="inline-flex items-center gap-2.5 shrink-0 select-none">
      <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] flex items-center justify-center shrink-0">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M12 2.5L4.5 5.6V11.3C4.5 16.05 7.7 20.42 12 21.6C16.3 20.42 19.5 16.05 19.5 11.3V5.6L12 2.5Z"
            stroke="#2563EB"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M8.7 12.1L10.95 14.35L15.4 9.75"
            stroke="#2563EB"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      {!compact && (
        <div className="leading-tight text-left">
          <p className="text-[15px] font-bold tracking-tight text-[#172554] whitespace-nowrap">
            SecureCross
          </p>
          <p className="text-[9.5px] font-semibold tracking-[0.06em] uppercase text-[#64748B] whitespace-nowrap">
            Cross-Branch Auth V2.0
          </p>
        </div>
      )}
    </div>
  );
};
