let memoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setMemoryAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getMemoryAuthToken(): string | null {
  return memoryToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  lockedUntil?: number;
  constructor(message: string, status: number, lockedUntil?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.lockedUntil = lockedUntil;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuthRedirect?: boolean } = {}
): Promise<T> {
  const { skipAuthRedirect, headers, ...rest } = options;
  const reqHeaders = new Headers(headers);
  reqHeaders.set('X-Requested-With', 'XMLHttpRequest');

  if (rest.body && !reqHeaders.has('Content-Type')) {
    reqHeaders.set('Content-Type', 'application/json');
  }

  if (memoryToken) {
    reqHeaders.set('Authorization', `Bearer ${memoryToken}`);
  }

  const response = await fetch(path, {
    ...rest,
    headers: reqHeaders,
    credentials: 'include',
  });

  const text = await response.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = {};
    }
  }

  if (!response.ok) {
    if (response.status === 401 && !skipAuthRedirect && unauthorizedHandler) {
      unauthorizedHandler();
    }
    const errMsg =
      typeof data.error === 'string'
        ? data.error
        : `Request failed with status ${response.status}`;
    throw new ApiError(
      errMsg,
      response.status,
      typeof data.lockedUntil === 'number' ? data.lockedUntil : undefined
    );
  }

  return data as T;
}
