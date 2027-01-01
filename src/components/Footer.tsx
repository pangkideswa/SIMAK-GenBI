import { WhatsAppIcon } from './WhatsAppIcon';
import React, { useEffect, useState } from 'react';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function useWibYear() {
  const [year, setYear] = useState(() => new Date(Date.now() + WIB_OFFSET_MS).getUTCFullYear());

  useEffect(() => {
    let timer: number;
    function syncYear() {
      window.clearTimeout(timer);
      const now = Date.now() + WIB_OFFSET_MS;
      setYear(new Date(now).getUTCFullYear());
      // Jadwalkan tengah malam WIB berikutnya, termasuk setelah PWA aktif kembali.
      timer = window.setTimeout(syncYear, DAY_MS - (now % DAY_MS));
    }

    syncYear();
    document.addEventListener('visibilitychange', syncYear);
    window.addEventListener('pageshow', syncYear);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', syncYear);
      window.removeEventListener('pageshow', syncYear);
    };
  }, []);

  return year;
}

interface FooterProps {
  className?: string;
  showInstitution?: boolean;
  showWhatsApp?: boolean;
}

export const Footer: React.FC<FooterProps> = ({
  className = '',
  showInstitution = false,
  showWhatsApp = true,
}) => {
  const year = useWibYear();
  const rawWa = String(import.meta.env.VITE_SUPERADMIN_WA || '6281233436196').replace(/\D/g, '');
  const waNumber = rawWa.startsWith('0') ? '62' + rawWa.slice(1) : rawWa;
  const waUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(
    'Halo Admin SIMAK GENBI, saya ingin menanyakan kendala pada sistem.'
  )}`;

  const contactLink = showWhatsApp && (
    <a
      href={waUrl}
      target="_blank"
      rel="noopener noreferrer"
      title="Hubungi Super Admin via WhatsApp"
      aria-label="Hubungi Super Admin via WhatsApp"
      className="print:hidden fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] right-4 md:bottom-5 sm:right-5 z-40 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white border border-emerald-400/40 shadow-lg shadow-emerald-500/25 flex items-center justify-center transition-transform hover:scale-105 active:scale-95"
    >
      <WhatsAppIcon />
    </a>
  );

  return (
    <>
      <footer className={`w-full py-4 px-4 sm:px-6 mt-auto select-none ${className}`}>
        <div className="max-w-7xl mx-auto text-center space-y-1 text-[11px] sm:text-xs font-medium leading-relaxed min-w-0">
          {showInstitution && (
            <p className="text-[9px] sm:text-xs font-black tracking-normal sm:tracking-widest uppercase opacity-85 whitespace-nowrap overflow-hidden text-ellipsis">
              GENBI KOMISARIAT UNIVERSITAS MAJALENGKA
            </p>
          )}
          <p>
            ©{year} SIMAK GenBI. All Rights Reserved
          </p>
        </div>
      </footer>
      {contactLink}
    </>
  );
};

export default Footer;
