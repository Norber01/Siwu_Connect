import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

/**
 * Christmas decorations: lights under the top bar, a Santa hat on the logo, a greeting card on Home and a short
 * shower of gold stars when the app opens. They show from 15 December to 1 January and switch themselves off
 * afterwards. No database reads: everything is drawn here, and "closed" is remembered on the phone.
 */
export function isChristmasSeason(now = new Date()): boolean {
  const m = now.getMonth();
  const d = now.getDate();
  return (m === 11 && d >= 15) || (m === 0 && d <= 1);
}

const CARD_KEY = `siwu.xmasCard.${new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear()}`;
const STARS_KEY = 'siwu.xmasStars';
export const CHRISTMAS_TAG = 'AkpafuChristmas';

const BULBS = ['#ffd23f', '#e63946', '#2ec4b6', '#ff9f1c', '#9bdb4d'];

/** A string of coloured lights hanging just below the top bar. */
export function ChristmasLights() {
  const n = 14;
  let wire = 'M0 6 ';
  for (let i = 0; i < n; i++) {
    const x = i * 30 + 15;
    wire += `Q${x - 7} 14 ${x} 9 T${x + 15} 6 `;
  }
  return (
    <svg
      aria-hidden="true"
      data-testid="christmas-lights"
      viewBox="0 0 420 26"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 -bottom-[18px] h-[26px] w-full overflow-visible"
    >
      <path d={wire} fill="none" stroke="#24333b" strokeWidth="1.3" />
      {Array.from({ length: n }, (_, i) => {
        const c = BULBS[i % BULBS.length];
        return (
          <g key={i} transform={`translate(${i * 30 + 15} 9)`}>
            <rect x="-2.5" y="-1" width="5" height="4" rx="1" fill="#3b4a54" />
            <ellipse cx="0" cy="8" rx="9" ry="10" fill={c} opacity=".25" className="motion-safe:animate-[xmas-glow_2.4s_ease-in-out_infinite]" style={{ animationDelay: `${(i % 3) * 0.8}s` }} />
            <ellipse cx="0" cy="8" rx="4.2" ry="6" fill={c} />
            <ellipse cx="-1.3" cy="6" rx="1.2" ry="2" fill="#fff" opacity=".7" />
          </g>
        );
      })}
    </svg>
  );
}

/** A small Santa hat sitting on the corner of the logo tile. */
export function SantaHat() {
  return (
    <svg
      aria-hidden="true"
      data-testid="santa-hat"
      viewBox="0 0 60 50"
      width="30"
      height="25"
      className="pointer-events-none absolute -left-[7px] -top-[6px] -rotate-[24deg] drop-shadow"
    >
      <path d="M8 40 C14 18 30 4 48 10 C40 16 38 26 40 40Z" fill="#d62839" />
      <path d="M8 40 C14 18 30 4 48 10 C42 14 40 22 41 30Z" fill="#b51d2c" />
      <rect x="4" y="36" width="40" height="10" rx="5" fill="#fff" />
      <circle cx="49" cy="10" r="6" fill="#fff" />
    </svg>
  );
}

/** The Christmas greeting on Home, with a button that starts a #AkpafuChristmas post. Closing it hides it on this phone. */
export function ChristmasCard() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(CARD_KEY) === '1';
    } catch {
      return false;
    }
  });
  if (hidden || !isChristmasSeason()) return null;
  const close = () => {
    setHidden(true);
    try {
      localStorage.setItem(CARD_KEY, '1');
    } catch {
      /* storage unavailable */
    }
  };
  return (
    <section
      aria-label="Merry Christmas"
      className="relative mx-3 min-h-[128px] overflow-hidden rounded-[22px] bg-gradient-to-br from-[#0f5132] to-[#1f7a4a] py-4 pl-[108px] pr-4 text-white shadow-[0_6px_18px_rgba(15,81,50,.25)]"
    >
      <svg aria-hidden="true" viewBox="0 0 100 120" width="88" height="106" className="absolute bottom-1.5 left-3">
        <polygon points="50,6 54,16 65,16 56,22 59,32 50,26 41,32 44,22 35,16 46,16" fill="#ffd23f" />
        <path d="M50 24 L74 56 H62 L82 82 H66 L90 108 H10 L34 82 H18 L38 56 H26Z" fill="#2fb36b" />
        <path d="M50 24 L74 56 H62 L82 82 H66 L90 108 H50Z" fill="#23924f" />
        <rect x="44" y="108" width="12" height="10" fill="#8a5a2b" />
        <circle cx="40" cy="62" r="4" fill="#e63946" />
        <circle cx="60" cy="74" r="4" fill="#ffd23f" />
        <circle cx="34" cy="92" r="4" fill="#2ec4b6" />
        <circle cx="66" cy="96" r="4" fill="#e63946" />
        <circle cx="50" cy="48" r="3.5" fill="#ff9f1c" />
      </svg>
      <button
        type="button"
        onClick={close}
        aria-label="Close the Christmas card"
        className="absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-full text-lg font-bold text-white/75 hover:bg-white/10"
      >
        ×
      </button>
      <h2 className="pr-6 text-[20px] font-extrabold leading-tight !text-white">Merry Christmas, Akpafu! 🎄</h2>
      <p className="mt-1.5 text-[13.5px] leading-snug !text-white/90">
        From Odomi, Mempeasem, Todzi, Adokor and Sokpo. Share your Christmas photos with <b>#{CHRISTMAS_TAG}</b>
      </p>
      <Link
        to={`/new?text=${encodeURIComponent(`Merry Christmas from home! 🎄 #${CHRISTMAS_TAG}`)}`}
        className="mt-2.5 inline-block rounded-full bg-[#ffd23f] px-3.5 py-2 text-[13px] font-extrabold !text-[#3a2a00]"
      >
        📸 Share a Christmas photo
      </Link>
    </section>
  );
}

const GLYPHS = ['★', '✦', '✧', '❄'];

/** Gold stars drifting down for about 3 seconds, once each time the app is opened (not on every page). */
export function ChristmasStars() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!isChristmasSeason() || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    try {
      if (sessionStorage.getItem(STARS_KEY)) return;
      sessionStorage.setItem(STARS_KEY, '1');
    } catch {
      /* storage unavailable: show once for this page load */
    }
    setShow(true);
    const t = setTimeout(() => setShow(false), 4200);
    return () => clearTimeout(t);
  }, []);
  if (!show) return null;
  return (
    <div aria-hidden="true" data-testid="christmas-stars" className="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
      {Array.from({ length: 26 }, (_, i) => (
        <span
          key={i}
          className="absolute animate-[xmas-fall_3.2s_ease-in_forwards]"
          style={{
            left: `${(i * 37) % 100}%`,
            top: '-24px',
            fontSize: `${9 + ((i * 7) % 13)}px`,
            color: i % 3 ? '#f5c542' : '#ffffff',
            textShadow: '0 0 6px rgba(245,197,66,.8)',
            animationDelay: `${((i * 13) % 10) / 10}s`,
          }}
        >
          {GLYPHS[i % GLYPHS.length]}
        </span>
      ))}
    </div>
  );
}
