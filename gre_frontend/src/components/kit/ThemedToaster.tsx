'use client';

import { useEffect, useState } from 'react';
import { Toaster } from 'sonner';

/** Sonner follows the app's own dark/light class, not the phone's setting. */
export function ThemedToaster() {
  const [dark, setDark] = useState(true);
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setDark(root.classList.contains('dark'));
    read();
    const obs = new MutationObserver(read);
    obs.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return <Toaster position="top-center" richColors closeButton theme={dark ? 'dark' : 'light'} />;
}
