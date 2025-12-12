import React, { useState, useCallback } from 'react';
import Scene from './components/Scene';
import UI from './components/UI';
import { UIStatus } from './types';

// Default photos to start with
const DEFAULT_PHOTOS = [
  "https://picsum.photos/id/1011/600/800", 
  "https://picsum.photos/id/1012/600/800",
  "https://picsum.photos/id/1025/600/800",
  "https://picsum.photos/id/177/600/800",
  "https://picsum.photos/id/237/600/800",
  "https://picsum.photos/id/338/600/800",
  "https://picsum.photos/id/433/600/800",
  "https://picsum.photos/id/550/600/800"
];

const App: React.FC = () => {
  const [photoUrls, setPhotoUrls] = useState<string[]>(DEFAULT_PHOTOS);
  const [isLoading, setIsLoading] = useState(true);
  const [loadingText, setLoadingText] = useState("Initializing...");
  const [status, setStatus] = useState<UIStatus>({ text: "INITIALIZING AI...", color: '#D4AF37' });

  const handleStatusChange = useCallback((newStatus: UIStatus) => {
    setStatus(prev => {
        if (prev.text === newStatus.text && prev.color === newStatus.color) return prev;
        return newStatus;
    });
  }, []);

  const handleLoadingChange = useCallback((loading: boolean, text: string = "") => {
    setIsLoading(loading);
    if (text) setLoadingText(text);
  }, []);

  const handlePhotoUpload = useCallback((files: File[]) => {
    const urls = files.map(file => URL.createObjectURL(file));
    setPhotoUrls(urls);
  }, []);

  return (
    <div className="relative w-full h-screen bg-[#000502] overflow-hidden">
      <Scene 
        photoUrls={photoUrls} 
        onStatusChange={handleStatusChange}
        onLoadingChange={handleLoadingChange}
      />
      <UI 
        isLoading={isLoading} 
        loadingText={loadingText} 
        status={status}
        onPhotoUpload={handlePhotoUpload}
      />
    </div>
  );
};

export default App;