import { useEffect, useRef } from 'react';

export function LoginBackdrop({ dark }: { dark: boolean }) {
  const campus = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference) and (pointer: fine)');
    const move = (event: PointerEvent) => {
      if (!motion.matches || !campus.current) return;
      const x = (0.5 - event.clientX / window.innerWidth) * 18;
      const y = (0.5 - event.clientY / window.innerHeight) * 12;
      campus.current.style.translate = `${x}px ${y}px`;
    };
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, []);

  return (
    <div aria-hidden="true" className="login-backdrop pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <img
        ref={campus}
        src="/rektorat-unma.jpg"
        alt=""
        className={`login-campus absolute size-full object-cover object-[55%_top] transition-opacity duration-700 ${dark ? 'opacity-40' : 'opacity-100'}`}
      />
      <div className="login-tint absolute inset-0" />
      <svg className="absolute bottom-0 h-[32%] w-full max-sm:hidden" viewBox="0 0 1440 280" preserveAspectRatio="none" fill="none">
        <defs>
          <linearGradient id="wind-light">
            <stop stopColor="#44dfff" />
            <stop offset=".4" stopColor="#90faff" />
            <stop offset=".74" stopColor="#367aff" />
            <stop offset="1" stopColor="#31d8ff" />
          </linearGradient>
        </defs>
        <path fill="#163e77" opacity=".65" d="M0 175L95 156 148 139 220 120 270 92 294 87 343 51 357 48 373 54 391 51 414 70 452 87 495 115 548 129 642 158 768 174 966 186 1440 126V280H0Z" />
        <path fill="#071d49" opacity=".75" d="M0 146L135 171 218 163 325 176 442 144 562 177 620 181 742 210 930 144 1190 169 1440 115V280H0Z" />
        <g stroke="url(#wind-light)">
          {Array.from({ length: 22 }, (_, i) => (
            <path
              key={i}
              d={`M-20 ${60+i*6} C310 ${325-i*9} 485 ${55+i*9} 775 ${142+i*3} S1200 ${220-i*9} 1470 ${26+i*6}`}
              strokeOpacity={i % 7 === 0 ? 0.66 : 0.21}
              className={i % 7 === 0 ? 'wind-trail' : undefined}
              pathLength="1000"
            />
          ))}
        </g>
      </svg>
      <svg className="absolute bottom-0 h-[34%] w-full sm:hidden" viewBox="0 0 400 100" preserveAspectRatio="none" fill="none">
        <defs>
          <linearGradient id="mobile-wind">
            <stop stopColor="#3c92ff" />
            <stop offset=".42" stopColor="#62ffff" />
            <stop offset=".8" stopColor="#489cff" />
            <stop offset="1" stopColor="#60eeff" />
          </linearGradient>
          <linearGradient id="ciremai" x2="0" y2="1">
            <stop stopColor="#448ac2" />
            <stop offset=".88" stopColor="#0a2755" />
          </linearGradient>
        </defs>
        <path fill="url(#ciremai)" d="M0 78L140 67 184 59 213 50 240 39 251 37 270 26 282 22 297 10 304 9 310 11 317 10 327 18 338 23 349 31 365 36 383 45 400 48V100H0Z" />
        <path fill="#153d70" d="M0 67L45 58 92 73 170 72 205 59 232 62 258 50 276 46 312 60 332 55 365 50 400 37V100H0Z" />
        <path fill="#071d49" d="M0 48Q72 57 120 74T244 73L278 59 298 56 335 62 400 48V100H0Z" />
        <g stroke="url(#mobile-wind)">
          {Array.from({ length: 12 }, (_, i) => (
            <path key={i} pathLength="1000" strokeOpacity={i % 4 ? .26 : .9}
              strokeWidth=".6" className={i % 4 ? undefined : 'wind-trail'}
              d={`M0 ${44+i*2.7} C120 ${115-i*3} 160 ${41+i*3} 255 ${64+i*1.3} S370 ${65-i*2} 410 ${46+i*3}`} />
          ))}
        </g>
      </svg>
    </div>
  );
}
