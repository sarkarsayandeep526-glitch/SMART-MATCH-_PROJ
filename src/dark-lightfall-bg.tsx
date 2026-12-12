import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Lightfall from './components/Lightfall';

const DarkModeLightfallBackground: React.FC = () => {
  const [isDark, setIsDark] = useState<boolean>(() =>
    document.body.classList.contains('dark-mode')
  );
  const [mountKey, setMountKey] = useState<number>(0);

  useEffect(() => {
    const syncThemeState = () => {
      const darkNow = document.body.classList.contains('dark-mode');
      setIsDark((prev) => {
        if (!prev && darkNow) {
          // Increment key on each transition into dark mode so Lightfall plays its warp intro fresh
          setMountKey((k) => k + 1);
        }
        return darkNow;
      });
    };

    syncThemeState();

    const observer = new MutationObserver(syncThemeState);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['class'],
    });

    window.addEventListener('smartmatch:theme-change', syncThemeState);

    return () => {
      observer.disconnect();
      window.removeEventListener('smartmatch:theme-change', syncThemeState);
    };
  }, []);

  if (!isDark) return null;

  return (
    <Lightfall
      key={mountKey}
      colors={['#ffffff']}
      backgroundColor="#94a3b8"
      speed={0.3}
      streakCount={2}
      streakWidth={0.8}
      twinkle={0.3}
      backgroundGlow={0.1}
      headGlow={0.6}
      bloom={0.35}
      mouseInteraction
      holdToWarp
      intro
    />
  );
};

function mountDarkLightfall() {
  const host = document.getElementById('darkLightfallRoot');
  if (!host) return;
  const root = createRoot(host);
  root.render(<DarkModeLightfallBackground />);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountDarkLightfall, { once: true });
} else {
  mountDarkLightfall();
}
