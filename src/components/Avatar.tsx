import { useState } from 'react';
import { Users } from 'lucide-react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  isGroup?: boolean;
  isOnline?: boolean;
}

const SIZE_CLASSES = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-16 h-16 text-xl',
};

const FALLBACK_TONES = [
  'from-emerald-700 to-teal-900 text-emerald-50',
  'from-sky-700 to-indigo-900 text-sky-50',
  'from-amber-600 to-orange-900 text-amber-50',
  'from-violet-700 to-purple-900 text-violet-50',
  'from-teal-700 to-cyan-900 text-teal-50',
];

function pickTone(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return FALLBACK_TONES[sum % FALLBACK_TONES.length];
}

export function Avatar({ src, name, size = 'md', isGroup = false, isOnline = false }: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('') || 'C';

  const resolvedSrc =
    src || (isGroup ? '/src/assets/images/group_abstract_avatar_1797137952027.jpg' : '');

  return (
    <div className={`relative shrink-0 ${SIZE_CLASSES[size]} rounded-full`}>
      {resolvedSrc && !imgFailed ? (
        <img
          src={resolvedSrc}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full rounded-full object-cover border cl-border cl-surface-2"
        />
      ) : (
        <div
          className={`w-full h-full rounded-full flex items-center justify-center bg-gradient-to-br ${pickTone(name)} border cl-border font-semibold select-none`}
        >
          {isGroup ? <Users className="w-4 h-4" /> : initials}
        </div>
      )}
      {isOnline && (
        <span
          aria-label="Online"
          className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-[var(--cl-surface)]"
        />
      )}
    </div>
  );
}
