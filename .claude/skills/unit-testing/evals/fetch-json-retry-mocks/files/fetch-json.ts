export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export interface FetchJsonOptions {
  retries?: number;
  baseDelayMs?: number;
  fetchImpl?: typeof fetch;
  logger?: Pick<Console, 'warn'>;
}

export async function fetchJson<T>(url: string, options: FetchJsonOptions = {}): Promise<T> {
  const { retries = 2, baseDelayMs = 200, fetchImpl = fetch, logger = console } = options;
  let attempt = 0;
  for (;;) {
    try {
      const res = await fetchImpl(url);
      if (!res.ok) throw new HttpError(res.status, `Request to ${url} failed with ${res.status}`);
      return (await res.json()) as T;
    } catch (err) {
      const retryable = !(err instanceof HttpError) || err.status >= 500;
      if (!retryable || attempt >= retries) throw err;
      const delay = baseDelayMs * 2 ** attempt;
      logger.warn(`fetchJson: attempt ${attempt + 1} failed, retrying in ${delay}ms`);
      await new Promise((resolve) => setTimeout(resolve, delay));
      attempt++;
    }
  }
}
