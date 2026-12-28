import type { ReactNode } from 'react';
import './Dashboard.css';

export function DashboardBanner({ children }: { children: ReactNode }) {
  return (
    <section className="dashboard-banner">
      <svg aria-hidden="true" viewBox="0 0 1000 70" preserveAspectRatio="none">
        <path fill="#427ac0" stroke="#89cdfa" strokeWidth="1.2" d="M0 64L225 58 320 51 356 53 435 42 492 39 535 30 555 29 601 15 624 5 637 7 650 5 683 18 705 22 758 37 779 36 827 46 915 38 1000 24V70H0Z" />
        <path fill="#1c4784" d="M0 66L331 55 414 48 477 51 573 34 628 14 604 31 648 26 694 36 746 44 837 42 908 48 1000 32V70H0Z" />
        <path fill="#071d49" d="M0 65L275 55 355 59 465 52 584 58 694 43 823 55 940 43 1000 56V70H0Z" />
        {Array.from({length: 10}, (_, i) => (
          <path key={i} fill="none" stroke="#64e9ff" strokeOpacity=".2"
            d={`M0 ${46+i*2} C260 ${83-i*2} 385 ${32+i*4} 578 ${52+i} S807 ${73-i*5} 1000 ${12+i*4}`} />
        ))}
        <g className="banner-wind" fill="none" stroke="#8cf5ff" strokeLinecap="round">
          <path pathLength="1000" d="M0 38 C205 82 340 25 540 49 S820 54 1000 20" />
          <path pathLength="1000" d="M0 45 C205 86 342 33 540 54 S820 60 1000 28" />
          <path pathLength="1000" d="M0 59 C240 32 395 75 590 59 S830 29 1000 48" />
        </g>
      </svg>
      <div className="relative">{children}</div>
    </section>
  );
}
