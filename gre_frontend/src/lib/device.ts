/** A burst of card suits from where the right answer was tapped. */
export function burstConfetti(x = window.innerWidth / 2, y = window.innerHeight / 2) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < 24; i++) {
    const el = document.createElement('span');
    el.className = 'pip-confetti';
    el.textContent = ['♠', '♥', '♣', '♦'][i % 4] ?? '♠';
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    const angle = Math.random() * Math.PI * 2;
    const dist = 60 + Math.random() * 110;
    document.body.appendChild(el);
    requestAnimationFrame(() => {
      el.style.transform = `translate(${Math.cos(angle) * dist}px,${Math.sin(angle) * dist + 40}px) rotate(${Math.random() * 360}deg)`;
      el.style.opacity = '0';
    });
    setTimeout(() => el.remove(), 900);
  }
}

/** Pronounce a word with the browser's own speech engine. */
export function speak(text: string) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.toLowerCase());
  u.lang = 'en-US';
  u.rate = 0.9;
  window.speechSynthesis.speak(u);
}

/**
 * Stops a held arrow key or a double swipe from skipping cards: one card per
 * 200ms. It used to freeze input for 10 seconds after 20 quick actions, which
 * looked like the app had broken.
 */
let lastAction = 0;
export function recordAction(now = Date.now()) {
  if (now - lastAction < 200) return false;
  lastAction = now;
  return true;
}
