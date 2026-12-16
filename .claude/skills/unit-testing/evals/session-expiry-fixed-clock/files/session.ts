export interface Session {
  id: string;
  userId: string;
  issuedAt: string;
  ttlSeconds: number;
}

export function createSession(userId: string, ttlSeconds = 3600): Session {
  if (!userId) throw new Error('userId is required');
  if (ttlSeconds <= 0) throw new RangeError('ttlSeconds must be positive');
  return {
    id: `sess_${Math.random().toString(36).slice(2, 10)}`,
    userId,
    issuedAt: new Date().toISOString(),
    ttlSeconds,
  };
}

function expiresAtMs(session: Session): number {
  return Date.parse(session.issuedAt) + session.ttlSeconds * 1000;
}

export function isExpired(session: Session, skewSeconds = 0): boolean {
  return Date.now() + skewSeconds * 1000 >= expiresAtMs(session);
}

export function remainingSeconds(session: Session): number {
  return Math.max(0, Math.floor((expiresAtMs(session) - Date.now()) / 1000));
}
