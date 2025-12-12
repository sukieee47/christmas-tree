import React, { ChangeEvent } from 'react';
import { UIStatus } from '../types';

interface UIProps {
  isLoading: boolean;
  loadingText: string;
  status: UIStatus;
  onPhotoUpload: (files: File[]) => void;
}

const UI: React.FC<UIProps> = ({ isLoading, loadingText, status, onPhotoUpload }) => {
  
  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onPhotoUpload(Array.from(e.target.files));
    }
  };

  return (
    <>
      {/* Loader */}
      <div 
        className={`fixed inset-0 bg-black z-50 flex flex-col justify-center items-center text-[#D4AF37] transition-opacity duration-500 pointer-events-none ${isLoading ? 'opacity-100' : 'opacity-0'}`}
      >
        <div className="text-3xl font-bold tracking-widest animate-pulse">LOADING MEMORIES...</div>
        <div className="text-sm mt-4 opacity-70">{loadingText}</div>
      </div>

      {/* Main UI */}
      <div className="absolute top-0 left-0 w-full h-full z-20 pointer-events-none flex flex-col justify-between p-8">
        <div className="header">
            <h1 className="text-4xl md:text-6xl font-bold tracking-[0.15em] text-[#D4AF37] drop-shadow-[0_0_15px_rgba(212,175,55,0.6)]">
                MERRY CHRISTMAS
            </h1>
            <p className="text-[#D4AF37] opacity-80 text-sm tracking-[0.3em] mt-2">
                SPECIAL EDITION
            </p>
        </div>
         
        <div className="text-[#D4AF37] text-sm font-mono opacity-80 text-right">
            <div 
              className="transition-colors duration-300 font-bold"
              style={{ color: status.color }}
            >
                {status.text}
            </div>
            <div className="mt-1 text-xs opacity-50">FALLBACK: CLICK & DRAG TO ROTATE | HOLD CLICK TO UNLEASH</div>
        </div>
      </div>

      {/* Photo Upload Control */}
      <div className="absolute top-4 right-4 z-40 pointer-events-auto">
        <label className="cursor-pointer bg-[#D4AF37] hover:bg-[#b5952f] text-black text-xs font-bold py-2 px-4 rounded shadow-lg transition-transform transform hover:scale-105 active:scale-95">
          UPLOAD PHOTOS
          <input 
            type="file" 
            accept="image/*" 
            multiple 
            className="hidden" 
            onChange={handleFileChange}
          />
        </label>
      </div>
    </>
  );
};

export default UI;