import { useEffect, useState } from 'react';
import type { GearPieceRaw, WeaponRaw } from '../../types';
import { getEssenceIconUrl, getGearIconUrl, getWeaponIconUrl } from '../assets';
import { RARITY_BAR_COLORS } from '../constants';
import { GearPartIcon, WeaponTypeIcon } from '../icons/EndfieldIcons';

export type ItemIconSize = 'xs' | 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<ItemIconSize, { box: string; pad: string; fallback: number }> = {
  xs: { box: 'h-6 w-6', pad: 'p-0.5', fallback: 13 },
  sm: { box: 'h-9 w-9', pad: 'p-1', fallback: 16 },
  md: { box: 'h-12 w-12', pad: 'p-1', fallback: 20 },
  lg: { box: 'h-16 w-16', pad: 'p-1.5', fallback: 24 },
};

const RARITY_GLOW: Record<number, string> = {
  6: 'radial-gradient(circle at 50% 85%, rgba(255, 122, 47, 0.24), transparent 72%)',
  5: 'radial-gradient(circle at 50% 85%, rgba(255, 200, 69, 0.20), transparent 72%)',
  4: 'radial-gradient(circle at 50% 85%, rgba(167, 139, 250, 0.20), transparent 72%)',
  3: 'radial-gradient(circle at 50% 85%, rgba(56, 189, 248, 0.16), transparent 72%)',
};

export interface WeaponIconProps {
  weapon: Pick<WeaponRaw, 'id' | 'name' | 'rarity' | 'weaponType'>;
  size?: ItemIconSize;
  dimmed?: boolean;
  className?: string;
}

export function WeaponIcon({
  weapon,
  size = 'md',
  dimmed = false,
  className = '',
}: WeaponIconProps) {
  const src = getWeaponIconUrl(weapon.id);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [weapon.id]);

  const cfg = SIZE_CLASSES[size];
  const bar = RARITY_BAR_COLORS[weapon.rarity] ?? 'bg-ef-muted';
  const showImg = Boolean(src && !failed);

  return (
    <div
      className={`relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden border border-ef-border-hi bg-ef-void/90 ef-chamfer-sm ${cfg.box} ${className}`.trim()}
      style={
        !dimmed && RARITY_GLOW[weapon.rarity]
          ? { backgroundImage: RARITY_GLOW[weapon.rarity] }
          : undefined
      }
      title={weapon.name}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 w-[2px] ${dimmed ? 'bg-ef-border' : bar}`}
      />
      {showImg ? (
        <img
          src={src!}
          alt={weapon.name}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className={`h-full w-full object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.75)] ${cfg.pad} ${
            dimmed ? 'grayscale opacity-50' : ''
          }`}
        />
      ) : (
        <WeaponTypeIcon
          weaponType={weapon.weaponType}
          size={cfg.fallback}
          className={dimmed ? 'text-ef-dim' : 'text-ef-muted'}
        />
      )}
    </div>
  );
}

export interface GearIconProps {
  piece: Pick<GearPieceRaw, 'id' | 'name' | 'part'>;
  partSlot?: 'body' | 'gloves' | 'kit1' | 'kit2';
  isFlex?: boolean;
  size?: ItemIconSize;
  className?: string;
}

export function GearIcon({
  piece,
  partSlot,
  isFlex = false,
  size = 'md',
  className = '',
}: GearIconProps) {
  const src = getGearIconUrl(piece.id);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [piece.id]);

  const cfg = SIZE_CLASSES[size];
  const resolvedPart: 'body' | 'gloves' | 'kit1' | 'kit2' =
    partSlot ??
    (piece.part === 'body' ? 'body' : piece.part === 'gloves' ? 'gloves' : 'kit1');
  const showImg = Boolean(src && !failed);

  return (
    <div
      className={`relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden border bg-ef-void/90 ef-chamfer-sm ${
        isFlex ? 'border-ef-yellow/60' : 'border-ef-border-hi'
      } ${cfg.box} ${className}`.trim()}
      style={{
        backgroundImage: isFlex
          ? 'radial-gradient(circle at 50% 85%, rgba(255, 230, 0, 0.22), transparent 72%)'
          : 'radial-gradient(circle at 50% 85%, rgba(56, 214, 255, 0.16), transparent 72%)',
      }}
      title={piece.name}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 w-[2px] ${isFlex ? 'bg-ef-yellow' : 'bg-ef-cyan'}`}
      />
      {showImg ? (
        <img
          src={src!}
          alt={piece.name}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className={`h-full w-full object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.75)] ${cfg.pad}`}
        />
      ) : (
        <GearPartIcon
          part={resolvedPart}
          size={cfg.fallback}
          className={isFlex ? 'text-ef-yellow' : 'text-ef-cyan'}
        />
      )}
    </div>
  );
}

export interface EssenceIconProps {
  rarity?: 5 | 4 | 3 | 2;
  size?: number;
  className?: string;
}

export function EssenceIcon({ rarity = 5, size = 18, className = '' }: EssenceIconProps) {
  const src = getEssenceIconUrl(rarity);
  const [failed, setFailed] = useState(false);

  if (!src || failed) return null;

  return (
    <img
      src={src}
      alt={`Tier ${rarity} Essence`}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`inline-block shrink-0 object-contain drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)] ${className}`.trim()}
    />
  );
}
