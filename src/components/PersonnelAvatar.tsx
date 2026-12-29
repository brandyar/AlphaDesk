import React, { useEffect, useState } from 'react';
import { Personnel } from '../types';
import { getAvatarUrl } from '../utils';

interface PersonnelAvatarEntry {
  id: string;
  userId?: string;
  name: string;
  normalizedName: string;
  avatarUrl: string;
}

let avatarRegistry: PersonnelAvatarEntry[] = [];
const registryListeners = new Set<() => void>();

function normalizePersianName(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/آ/g, 'ا')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ');
}

export function syncPersonnelAvatarRegistry(
  personnelList: Personnel[] = [],
  extraEntries: Array<{
    id?: string | null;
    user_id?: string | null;
    name?: string | null;
    profile_image?: string | null;
    avatar?: string | null;
  } | null | undefined> = []
): void {
  const next: PersonnelAvatarEntry[] = [];
  const seenIds = new Set<string>();

  const addEntry = (item: {
    id?: string | null;
    user_id?: string | null;
    name?: string | null;
    profile_image?: string | null;
    avatar?: string | null;
  }) => {
    const id = item.id ? String(item.id).trim() : '';
    const userId = item.user_id ? String(item.user_id).trim() : '';
    const name = item.name ? String(item.name).trim() : '';
    const rawAvatar = item.profile_image || item.avatar || (item as any).avater || '';
    const avatarUrl = getAvatarUrl(rawAvatar, name);

    if (id && seenIds.has(id)) {
      const existing = next.find((e) => e.id === id);
      if (existing && !existing.avatarUrl && avatarUrl) {
        existing.avatarUrl = avatarUrl;
      }
      return;
    }
    if (id) seenIds.add(id);

    next.push({
      id,
      userId: userId || undefined,
      name,
      normalizedName: normalizePersianName(name),
      avatarUrl,
    });
  };

  for (const p of personnelList || []) {
    if (p) addEntry(p);
  }
  for (const extra of extraEntries || []) {
    if (extra) addEntry(extra);
  }

  avatarRegistry = next;
  registryListeners.forEach((listener) => listener());
}

export function resolvePersonnelAvatarUrl(opts: {
  personnelId?: string | null;
  userId?: string | null;
  name?: string | null;
  avatar?: string | null;
  personnelList?: Personnel[];
}): string {
  const direct = getAvatarUrl(opts.avatar, opts.name || '');
  if (direct) return direct;

  const targetId = opts.personnelId ? String(opts.personnelId).trim() : '';
  const targetUserId = opts.userId ? String(opts.userId).trim() : '';
  const targetNormName = normalizePersianName(opts.name);

  if (opts.personnelList && opts.personnelList.length > 0) {
    const matched = opts.personnelList.find((p) => {
      if (targetId && (String(p.id) === targetId || (p.user_id && String(p.user_id) === targetId))) {
        return true;
      }
      if (targetUserId && (String(p.id) === targetUserId || (p.user_id && String(p.user_id) === targetUserId))) {
        return true;
      }
      if (targetNormName && normalizePersianName(p.name) === targetNormName) {
        return true;
      }
      return false;
    });
    if (matched) {
      const url = getAvatarUrl(matched.profile_image || matched.avatar || (matched as any).avater, matched.name);
      if (url) return url;
    }
  }

  if (targetId) {
    const byId = avatarRegistry.find((e) => e.id === targetId || e.userId === targetId);
    if (byId?.avatarUrl) return byId.avatarUrl;
  }
  if (targetUserId) {
    const byUser = avatarRegistry.find((e) => e.userId === targetUserId || e.id === targetUserId);
    if (byUser?.avatarUrl) return byUser.avatarUrl;
  }
  if (targetNormName) {
    const byName = avatarRegistry.find((e) => e.normalizedName && e.normalizedName === targetNormName);
    if (byName?.avatarUrl) return byName.avatarUrl;
  }

  return '';
}

function getInitials(name?: string | null): string {
  const trimmed = String(name || '').trim();
  if (!trimmed) return '؟';
  return trimmed.charAt(0);
}

export type PersonnelAvatarSize = '2xs' | 'xs' | 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<PersonnelAvatarSize, string> = {
  '2xs': 'w-5 h-5 text-[10px]',
  xs: 'w-6 h-6 text-[11px]',
  sm: 'w-7 h-7 text-xs',
  md: 'w-9 h-9 text-xs',
  lg: 'w-11 h-11 text-sm',
};

export interface PersonnelAvatarProps {
  name?: string | null;
  personnelId?: string | null;
  userId?: string | null;
  avatar?: string | null;
  personnelList?: Personnel[];
  size?: PersonnelAvatarSize;
  className?: string;
  title?: string;
}

export const PersonnelAvatar: React.FC<PersonnelAvatarProps> = ({
  name,
  personnelId,
  userId,
  avatar,
  personnelList,
  size = 'xs',
  className = '',
  title,
}) => {
  const [, setVersion] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    const listener = () => setVersion((v) => v + 1);
    registryListeners.add(listener);
    return () => {
      registryListeners.delete(listener);
    };
  }, []);

  const avatarUrl = resolvePersonnelAvatarUrl({
    personnelId,
    userId,
    name,
    avatar,
    personnelList,
  });

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.xs;
  const label = name || 'همکار';

  return (
    <span
      title={title || label}
      className={`relative inline-flex items-center justify-center rounded-full shrink-0 overflow-hidden select-none bg-emerald-500/15 dark:bg-[#1DB954]/15 text-emerald-700 dark:text-[#1DB954] border border-emerald-500/30 dark:border-[#1DB954]/30 font-bold leading-none ${sizeClass} ${className}`}
    >
      {avatarUrl && !imgFailed ? (
        <img
          src={avatarUrl}
          alt={label}
          className="w-full h-full object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span>{getInitials(label)}</span>
      )}
    </span>
  );
};

export interface PersonnelNameWithAvatarProps extends PersonnelAvatarProps {
  textClassName?: string;
  wrapperClassName?: string;
  fallbackText?: string;
}

export const PersonnelNameWithAvatar: React.FC<PersonnelNameWithAvatarProps> = ({
  name,
  personnelId,
  userId,
  avatar,
  personnelList,
  size = 'xs',
  className = '',
  textClassName = '',
  wrapperClassName = '',
  fallbackText = 'نامشخص',
  title,
}) => {
  const displayName = (name && String(name).trim()) || fallbackText;
  return (
    <span className={`inline-flex items-center gap-1.5 min-w-0 ${wrapperClassName}`}>
      <PersonnelAvatar
        name={displayName}
        personnelId={personnelId}
        userId={userId}
        avatar={avatar}
        personnelList={personnelList}
        size={size}
        className={className}
        title={title || displayName}
      />
      <span className={`truncate ${textClassName}`}>{displayName}</span>
    </span>
  );
};
