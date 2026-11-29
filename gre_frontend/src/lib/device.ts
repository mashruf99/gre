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
 * Stops a held arrow key or a frantic swipe from dealing cards faster than
 * anyone can read them: 20 actions in 5 seconds pauses input for 10.
 */
const stamps: number[] = [];
let blockedUntil = 0;
export function recordAction(now = Date.now()) {
  if (now < blockedUntil) return false;
  while (stamps.length && now - stamps[0]! >= 5000) stamps.shift();
  stamps.push(now);
  if (stamps.length >= 20) {
    blockedUntil = now + 10000;
    stamps.length = 0;
    return false;
  }
  return true;
}
