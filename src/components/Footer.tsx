import { WhatsAppIcon } from './WhatsAppIcon';
import React from 'react';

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
        <div className="max-w-7xl mx-auto text-center space-y-1 text-[10px] sm:text-[11px] font-medium opacity-70 leading-relaxed min-w-0">
          {showInstitution && (
            <p className="text-[9px] sm:text-xs font-black tracking-normal sm:tracking-widest uppercase opacity-85 whitespace-nowrap overflow-hidden text-ellipsis">
              GENBI KOMISARIAT UNIVERSITAS MAJALENGKA
            </p>
          )}
          <p>
            &copy; 2026 SIMAK GenBI &mdash; All Rights Reserved
          </p>
        </div>
      </footer>
      {contactLink}
    </>
  );
};

export default Footer;
