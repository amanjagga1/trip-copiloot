// Tavily-backed web search. Off when TAVILY_API_KEY is unset — the tool
// registration in toolRegistry skips webLookup in that case so the LLM
// doesn't see an unusable tool.

const TAVILY_ENDPOINT = 'https://api.tavily.com/search';
const REQUEST_TIMEOUT_MS = 12_000;

export interface WebSource {
  title: string;
  url: string;
  snippet: string;
}

export interface WebSearchResult {
  answer: string;
  sources: WebSource[];
}

export function isWebSearchEnabled(): boolean {
  return Boolean(process.env.TAVILY_API_KEY);
}

interface TavilyResponseItem {
  title?: string;
  url?: string;
  content?: string;
}

interface TavilyResponse {
  answer?: string;
  results?: TavilyResponseItem[];
}

export async function webSearch(
  query: string,
  opts: { maxResults?: number; depth?: 'basic' | 'advanced' } = {}
): Promise<WebSearchResult> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    throw new Error('TAVILY_API_KEY is not configured');
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(TAVILY_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: opts.depth ?? 'basic',
        include_answer: true,
        max_results: opts.maxResults ?? 5,
      }),
      signal: ctrl.signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Tavily ${res.status}: ${body.slice(0, 200)}`);
    }

    const data = (await res.json()) as TavilyResponse;
    const sources: WebSource[] = (data.results ?? []).map(r => ({
      title: r.title ?? '',
      url: r.url ?? '',
      snippet: (r.content ?? '').slice(0, 400),
    }));

    return {
      answer: data.answer ?? '',
      sources,
    };
  } finally {
    clearTimeout(timer);
  }
}
