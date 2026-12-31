import { useEffect, useState, type CSSProperties } from 'react';
import type { OperatorRaw } from '../../types';
import { getOperatorIconUrl } from '../assets';
import { ELEMENT_STYLES, RARITY_BAR_COLORS } from '../constants';
import { ElementIcon } from '../icons/EndfieldIcons';

export type OperatorPlateSize = 'xs' | 'sm' | 'md' | 'lg';

export type OperatorPlateSubject = Pick<OperatorRaw, 'id' | 'name' | 'rarity' | 'element'> &
  Partial<Pick<OperatorRaw, 'profession' | 'weaponType'>>;

export interface OperatorPlateProps {
  operator: OperatorPlateSubject;
  size?: OperatorPlateSize;
  isPilot?: boolean;
  unowned?: boolean;
  className?: string;
}

const CALLSIGN_OVERRIDES: Record<string, string> = {
  chr_0003_endminf: 'EN',
  chr_0004_pelica: 'PE',
  chr_0005_chen: 'CQ',
  chr_0006_wolfgd: 'WG',
  chr_0007_ikut: 'AL',
  chr_0009_azrila: 'EM',
  chr_0011_seraph: 'XH',
  chr_0012_avywen: 'AV',
  chr_0013_aglina: 'GB',
  chr_0014_aurora: 'SS',
  chr_0015_lifeng: 'LF',
  chr_0016_laevat: 'LA',
  chr_0017_yvonne: 'YV',
  chr_0018_dapan: 'DP',
  chr_0019_karin: 'AK',
  chr_0020_meurs: 'CT',
  chr_0021_whiten: 'ES',
  chr_0022_bounda: 'FL',
  chr_0023_antal: 'AN',
  chr_0024_deepfin: 'AE',
  chr_0025_ardelia: 'AD',
  chr_0026_lastrite: 'LR',
  chr_0027_tangtang: 'TT',
  chr_0028_wulfa: 'RS',
  chr_0029_pograni: 'PG',
  chr_0030_zhuangfy: 'ZF',
  chr_0031_mifu: 'MF',
  chr_0032_lizhiyan: 'AC',
  chr_0033_camille: 'CM',
  chr_0034_typhoea: 'TY',
  chr_0035_liino: 'LN',
  chr_0036_jsspsi: 'SI',
  chr_0037_minghe: 'AF',
  chr_0038_purrche: 'PC',
  chr_0039_mimino: 'MM',
  chr_0040_sweetpie: 'KY',
};

export function getOperatorCallsign(operator: Pick<OperatorRaw, 'id' | 'name'>): string {
  const mapped = CALLSIGN_OVERRIDES[operator.id];
  if (mapped) return mapped;
  const words = operator.name
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  const clean = operator.name.replace(/[^a-zA-Z0-9]/g, '');
  return clean.slice(0, 2).toUpperCase().padEnd(2, 'X');
}

export function getOperatorSerial(operatorId: string): string {
  const match = operatorId.match(/(\d{4})/);
  if (match) return match[1];
  const digits = operatorId.replace(/\D/g, '');
  if (digits.length > 0) return digits.slice(-4).padStart(4, '0');
  return operatorId.slice(-4).toUpperCase();
}

const SIZE_CONFIG: Record<
  OperatorPlateSize,
  {
    box: string;
    monogram: string;
    iconSize: number;
    iconPos: string;
    showSerial: boolean;
    serialClass: string;
    monogramOffset: string;
  }
> = {
  xs: {
    box: 'w-8 h-8',
    monogram: 'text-[11px] tracking-[0.06em]',
    iconSize: 9,
    iconPos: 'top-[3px] right-[3px]',
    showSerial: false,
    serialClass: 'text-[7px]',
    monogramOffset: 'pl-[3px] pt-[2px]',
  },
  sm: {
    box: 'w-10 h-10',
    monogram: 'text-[13px] tracking-[0.07em]',
    iconSize: 10,
    iconPos: 'top-[3px] right-[3px]',
    showSerial: true,
    serialClass: 'text-[7px] bottom-[2px] left-[6px]',
    monogramOffset: 'pl-[3px] -mt-[3px]',
  },
  md: {
    box: 'w-12 h-12',
    monogram: 'text-[16px] tracking-[0.08em]',
    iconSize: 12,
    iconPos: 'top-[4px] right-[4px]',
    showSerial: true,
    serialClass: 'text-[8px] bottom-[3px] left-[6px]',
    monogramOffset: 'pl-[3px] -mt-[4px]',
  },
  lg: {
    box: 'w-14 h-14',
    monogram: 'text-[19px] tracking-[0.09em]',
    iconSize: 14,
    iconPos: 'top-[4px] right-[5px]',
    showSerial: true,
    serialClass: 'text-[8px] bottom-[3px] left-[7px]',
    monogramOffset: 'pl-[3px] -mt-[5px]',
  },
};

export function OperatorPlate({
  operator,
  size = 'md',
  isPilot = false,
  unowned = false,
  className = '',
}: OperatorPlateProps) {
  const cfg = SIZE_CONFIG[size];
  const elStyle = ELEMENT_STYLES[operator.element];
  const rarityBar = RARITY_BAR_COLORS[operator.rarity] ?? 'bg-ef-muted';
  const callsign = getOperatorCallsign(operator);
  const serial = getOperatorSerial(operator.id);
  const imgUrl = getOperatorIconUrl(operator.id);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [operator.id]);

  const showImg = Boolean(imgUrl && !imgFailed);

  const hatchStyle: CSSProperties = unowned
    ? {
        backgroundImage:
          'repeating-linear-gradient(-45deg, rgba(148, 155, 166, 0.06) 0px, rgba(148, 155, 166, 0.06) 4px, transparent 4px, transparent 9px)',
      }
    : {
        backgroundImage: `repeating-linear-gradient(-45deg, ${elStyle.hex}18 0px, ${elStyle.hex}18 4px, transparent 4px, transparent 9px)`,
      };

  const containerState = unowned
    ? 'bg-ef-void/70 border border-dashed border-ef-border text-ef-dim'
    : isPilot
      ? 'bg-ef-elevated border border-ef-yellow ring-1 ring-ef-yellow/70 shadow-[0_0_14px_rgba(255,230,0,0.2)] text-ef-ink'
      : 'bg-ef-well border border-ef-border-hi text-ef-ink';

  return (
    <div
      className={`relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden ef-chamfer-sm ${cfg.box} ${containerState} ${className}`.trim()}
      style={hatchStyle}
      title={`${operator.name} [${callsign}-${serial}]`}
    >
      {/* Official Operator Headshot Portrait (with callsign fallback) */}
      {showImg ? (
        <>
          <img
            src={imgUrl!}
            alt={operator.name}
            loading="lazy"
            decoding="async"
            onError={() => setImgFailed(true)}
            className={`h-full w-full object-cover object-top transition ${
              unowned ? 'grayscale opacity-45' : ''
            }`}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-ef-void/80 via-ef-void/20 to-transparent"
          />
        </>
      ) : (
        <span
          className={`font-display font-bold leading-none ${cfg.monogram} ${cfg.monogramOffset} ${
            unowned ? 'text-ef-dim' : isPilot ? 'text-ef-yellow' : 'text-ef-ink'
          }`}
        >
          {callsign}
        </span>
      )}

      {/* 3px left vertical rarity bar */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 left-0 z-10 w-[3px] ${
          unowned ? 'bg-ef-border' : rarityBar
        }`}
      />

      {/* Pilot corner indicator pip */}
      {isPilot && !unowned && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-[3px] z-10 h-[3px] w-2.5 bg-ef-yellow"
        />
      )}

      {/* Element icon in top-right corner */}
      <span
        className={`pointer-events-none absolute z-10 leading-none ${cfg.iconPos} ${
          showImg ? 'rounded-[2px] bg-ef-void/75 p-[2px]' : ''
        } ${unowned ? 'text-ef-dim/60' : elStyle.text}`}
      >
        <ElementIcon element={operator.element} size={cfg.iconSize} />
      </span>

      {/* Micro serial code in bottom-left */}
      {cfg.showSerial && (
        <span
          className={`pointer-events-none absolute z-10 font-mono leading-none tracking-tight tabular-nums ${cfg.serialClass} ${
            unowned
              ? 'text-ef-dim/75'
              : showImg
                ? 'text-ef-ink/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]'
                : 'text-ef-muted/80'
          }`}
        >
          {serial}
        </span>
      )}
    </div>
  );
}
