import type { UserRole } from '../../../shared/protocol';

const SESSION_ID_KEY = 'pp_session_id';
const PROFILE_KEY = 'pp_profile';

export interface StoredProfile {
  nickname: string;
  role: UserRole;
}

/**
 * Generates a RFC 4122 v4 UUID even in non-secure HTTP contexts (e.g. mobile on LAN).
 */
function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  // Set version (4) and variant (10xx) bits
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Uses sessionStorage (NEVER localStorage) so:
 * - F5 reload reconnects the exact same player with vote & host status intact.
 * - Opening a second browser tab simulates a completely separate participant.
 */
export function getOrCreateSessionId(): string {
  try {
    const existing = window.sessionStorage.getItem(SESSION_ID_KEY);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) {
      return existing;
    }
    const created = generateUuidV4();
    window.sessionStorage.setItem(SESSION_ID_KEY, created);
    return created;
  } catch {
    return generateUuidV4();
  }
}

export function getSavedProfile(): StoredProfile | null {
  try {
    const raw = window.sessionStorage.getItem(PROFILE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredProfile>;
    if (
      typeof parsed.nickname === 'string' &&
      parsed.nickname.trim().length > 0 &&
      (parsed.role === 'player' || parsed.role === 'spectator')
    ) {
      return {
        nickname: parsed.nickname,
        role: parsed.role,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveProfile(profile: StoredProfile): void {
  try {
    window.sessionStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}
