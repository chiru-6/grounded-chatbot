declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    AI?: Ai;
    CHAT_LIMITER?: RateLimit;
    ADMIN_TOKEN?: string;
    OPENAI_API_KEY?: string;
    OPENAI_MODEL?: string;
    WORKERS_AI_MODEL?: string;
    MAX_DAILY_ANSWERS?: string;
    BOT_NAME?: string;
    FAKE_AI?: string;
    GENERAL_ANSWERS?: string;
    FALLBACK_API_KEY?: string;
    FALLBACK_BASE_URL?: string;
    FALLBACK_MODEL?: string;
  }
}
