import type { SVGProps } from 'react';
import type { Element, GearPart, Profession, WeaponType } from '../../types';

interface IconBaseProps extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> {
  size?: number;
  className?: string;
}

export interface ElementIconProps extends IconBaseProps {
  element: Element;
}

export function ElementIcon({ element, size = 16, className = '', ...rest }: ElementIconProps) {
  const shared: SVGProps<SVGSVGElement> = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': true,
    className: `inline-block shrink-0 ${className}`.trim(),
    ...rest,
  };

  switch (element) {
    case 'Electric':
      return (
        <svg {...shared}>
          <path
            d="M14.2 2L5.5 13.2H11.4L9.8 22L18.5 10.8H12.6L14.2 2Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'Heat':
      return (
        <svg {...shared}>
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2L17.8 9.2L15.8 11.4L19 15.4L12 22L5 15.4L8.2 11.4L6.2 9.2L12 2ZM12 11.4L14.7 15.2L12 18.2L9.3 15.2L12 11.4Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'Cryo':
      return (
        <svg {...shared}>
          <path
            d="M12 2V22M3.34 7L20.66 17M20.66 7L3.34 17"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="square"
          />
          <path
            d="M9.5 4.2L12 6.7L14.5 4.2M9.5 19.8L12 17.3L14.5 19.8M4.3 10.2L7.4 9.3L6.6 6.2M19.7 13.8L16.6 14.7L17.4 17.8M17.4 6.2L16.6 9.3L19.7 10.2M6.6 17.8L7.4 14.7L4.3 13.8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="square"
          />
          <polygon points="12,8.8 15.2,12 12,15.2 8.8,12" fill="currentColor" />
        </svg>
      );
    case 'Nature':
      return (
        <svg {...shared}>
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2.5L19.5 8.5L17.4 17.4L12 21.5L6.6 17.4L4.5 8.5L12 2.5ZM11.1 7.2V12.2L8.1 10.1L7.1 11.5L11.1 14.4V18.2H12.9V13.4L16.9 10.5L15.9 9.1L12.9 11.2V7.2H11.1Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'Physical':
      return (
        <svg {...shared}>
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 3.2L20.8 12L12 20.8L3.2 12L12 3.2ZM12 7.8L7.8 12L12 16.2L16.2 12L12 7.8Z"
            fill="currentColor"
          />
          <polygon points="12,9.8 14.2,12 12,14.2 9.8,12" fill="currentColor" />
          <path
            d="M3 3H6.2M3 3V6.2M21 3H17.8M21 3V6.2M3 21H6.2M3 21V17.8M21 21H17.8M21 21V17.8"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="square"
          />
        </svg>
      );
  }
}

export interface ProfessionIconProps extends IconBaseProps {
  profession: Profession;
}

export function ProfessionIcon({ profession, size = 16, className = '', ...rest }: ProfessionIconProps) {
  const shared: SVGProps<SVGSVGElement> = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': true,
    className: `inline-block shrink-0 ${className}`.trim(),
    ...rest,
  };

  switch (profession) {
    case 'Guard':
      return (
        <svg {...shared}>
          <path
            d="M5 4L8.5 4L12 9.2L15.5 4H19L13.8 11.8L19.5 19.5H15.8L12 14.2L8.2 19.5H4.5L10.2 11.8L5 4Z"
            fill="currentColor"
          />
          <rect x="4" y="10.8" width="3.5" height="2.4" fill="currentColor" />
          <rect x="16.5" y="10.8" width="3.5" height="2.4" fill="currentColor" />
        </svg>
      );
    case 'Defender':
      return (
        <svg {...shared}>
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2.5L20 5.8V12.8L12 21.5L4 12.8V5.8L12 2.5ZM12 5.4L6.5 7.6V11.8L12 17.8L17.5 11.8V7.6L12 5.4Z"
            fill="currentColor"
          />
          <path d="M12 7.2L15.2 9.4V11.7L12 15.1L8.8 11.7V9.4L12 7.2Z" fill="currentColor" />
        </svg>
      );
    case 'Supporter':
      return (
        <svg {...shared}>
          <polygon points="12,3 15.5,8.5 21,12 15.5,15.5 12,21 8.5,15.5 3,12 8.5,8.5" stroke="currentColor" strokeWidth="1.9" />
          <polygon points="12,8.5 15.5,12 12,15.5 8.5,12" fill="currentColor" />
          <path d="M4 4L7.2 7.2M20 4L16.8 7.2M4 20L7.2 16.8M20 20L16.8 16.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
        </svg>
      );
    case 'Caster':
      return (
        <svg {...shared}>
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2.5L21 18.5H3L12 2.5ZM12 7.3L7 16.1H17L12 7.3Z"
            fill="currentColor"
          />
          <polygon points="12,10.5 14.3,14.5 9.7,14.5" fill="currentColor" />
          <rect x="6" y="20" width="12" height="1.8" fill="currentColor" />
        </svg>
      );
    case 'Vanguard':
      return (
        <svg {...shared}>
          <path d="M12 3L20.5 11.5L18.4 13.6L12 7.2L5.6 13.6L3.5 11.5L12 3Z" fill="currentColor" />
          <path d="M12 10L20.5 18.5L18.4 20.6L12 14.2L5.6 20.6L3.5 18.5L12 10Z" fill="currentColor" />
        </svg>
      );
    case 'Striker':
      return (
        <svg {...shared}>
          <path
            d="M12 2.5V6.5M12 17.5V21.5M2.5 12H6.5M17.5 12H21.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="square"
          />
          <polygon
            points="12,5.5 18.5,12 12,18.5 5.5,12"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <polygon points="12,9.2 14.8,12 12,14.8 9.2,12" fill="currentColor" />
        </svg>
      );
  }
}

export interface WeaponTypeIconProps extends IconBaseProps {
  weaponType: WeaponType;
}

export function WeaponTypeIcon({ weaponType, size = 16, className = '', ...rest }: WeaponTypeIconProps) {
  const shared: SVGProps<SVGSVGElement> = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': true,
    className: `inline-block shrink-0 ${className}`.trim(),
    ...rest,
  };

  switch (weaponType) {
    case 'Sword':
      return (
        <svg {...shared}>
          <path d="M20.5 3.5L16.5 4.2L8.4 12.3L11.7 15.6L19.8 7.5L20.5 3.5Z" fill="currentColor" />
          <path d="M6.4 11.2L12.8 17.6L11.2 19.2L4.8 12.8L6.4 11.2Z" fill="currentColor" />
          <path d="M6.8 15.6L8.4 17.2L5.2 20.4L3.6 18.8L6.8 15.6Z" fill="currentColor" />
        </svg>
      );
    case 'Great Sword':
      return (
        <svg {...shared}>
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M21 3L14.2 4.2L6.8 11.6L12.4 17.2L19.8 9.8L21 3ZM17.6 6.4L12.4 11.6L11.2 10.4L16.4 5.2L17.6 6.4Z"
            fill="currentColor"
          />
          <path d="M5.2 11.4L12.6 18.8L10.8 20.6L3.4 13.2L5.2 11.4Z" fill="currentColor" />
          <path d="M5.8 16.4L7.6 18.2L4.6 21.2L2.8 19.4L5.8 16.4Z" fill="currentColor" />
        </svg>
      );
    case 'Polearm':
      return (
        <svg {...shared}>
          <path d="M21 3L14.5 5.2L16.3 7L14.2 9.1L14.9 9.8L17 7.7L18.8 9.5L21 3Z" fill="currentColor" />
          <path d="M15.4 7.2L16.8 8.6L4.6 20.8L3.2 19.4L15.4 7.2Z" fill="currentColor" />
          <path d="M12.2 7.8L16.2 11.8L14.8 13.2L10.8 9.2L12.2 7.8Z" fill="currentColor" />
        </svg>
      );
    case 'Arts Unit':
      return (
        <svg {...shared}>
          <polygon points="12,6.5 17.5,12 12,17.5 6.5,12" fill="currentColor" />
          <path
            d="M7.5 3.5H4V7.5M16.5 3.5H20V7.5M7.5 20.5H4V16.5M16.5 20.5H20V16.5"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="square"
          />
          <rect x="11" y="2.2" width="2" height="2.4" fill="currentColor" />
          <rect x="11" y="19.4" width="2" height="2.4" fill="currentColor" />
        </svg>
      );
    case 'Handcannon':
      return (
        <svg {...shared}>
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M3 6.5H19.5L21.5 8.5V11.5H15.5L13.8 14H10.6L9.4 20H5.4L6.8 12.8H4.5L3 11.3V6.5ZM10.4 11.5H13.4L12.6 12.8H10.1L10.4 11.5Z"
            fill="currentColor"
          />
          <rect x="17" y="4.8" width="2.4" height="1.2" fill="currentColor" />
        </svg>
      );
  }
}

export interface GearPartIconProps extends IconBaseProps {
  part: GearPart | 'kit1' | 'kit2';
}

export function GearPartIcon({ part, size = 16, className = '', ...rest }: GearPartIconProps) {
  const shared: SVGProps<SVGSVGElement> = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': true,
    className: `inline-block shrink-0 ${className}`.trim(),
    ...rest,
  };

  if (part === 'body') {
    return (
      <svg {...shared}>
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M7 3H10L12 5.4L14 3H17L20.5 6.8L18.2 10.2L17 9.4V20.5H7V9.4L5.8 10.2L3.5 6.8L7 3ZM9.5 10.5V13.5H14.5V10.5H9.5ZM9.5 15.5V17.5H14.5V15.5H9.5Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (part === 'gloves') {
    return (
      <svg {...shared}>
        <path
          d="M8.5 3.5H10.6V10H11.6V2.8H13.7V10H14.7V4H16.8V11.2L18.8 9.2L20.3 10.7L17.4 15.2V18.2H7.6V11.4L5.4 8.6L7 7.1L8.5 8.8V3.5Z"
          fill="currentColor"
        />
        <rect x="7" y="19.5" width="11" height="2" fill="currentColor" />
      </svg>
    );
  }

  // kit / kit1 / kit2
  return (
    <svg {...shared}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M8.5 3.5H15.5V6H19.5L21 7.5V19L19.5 20.5H4.5L3 19V7.5L4.5 6H8.5V3.5ZM10.3 6H13.7V5.1H10.3V6ZM6.5 10V13H11V10H6.5ZM13 10V13H17.5V10H13ZM6.5 15V17.2H17.5V15H6.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function EndfieldLogoMark({ size = 24, className = '', ...rest }: IconBaseProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`inline-block shrink-0 ${className}`.trim()}
      {...rest}
    >
      {/* Outer beveled Endfield diamond frame */}
      <path
        d="M12 1.5L22.5 12L12 22.5L1.5 12L12 1.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      {/* Upper primary tactical chevron */}
      <path
        d="M12 5.4L17.4 10.8L15.6 12.6L12 9L8.4 12.6L6.6 10.8L12 5.4Z"
        fill="currentColor"
      />
      {/* Lower nested chevron + core monolith pip */}
      <path
        d="M12 10.8L15.6 14.4L14 16L12 14L10 16L8.4 14.4L12 10.8Z"
        fill="currentColor"
      />
      <polygon points="12,16.1 13.7,17.8 12,19.5 10.3,17.8" fill="currentColor" />
    </svg>
  );
}
